#!/usr/bin/env python3
"""Exercise native Helm and Kubernetes validation without a chart test framework."""

import json
import subprocess
import sys
from pathlib import Path


def command(*args, **kwargs):
    """Run a native command and retain its failure output."""
    result = subprocess.run(args, text=True, capture_output=True, check=False, **kwargs)
    if result.returncode:
        print(result.stdout, result.stderr, file=sys.stderr)
        result.check_returncode()
    return result.stdout


def resources(manifest):
    """Read the JSON resource stream produced by native kubectl."""
    decoder = json.JSONDecoder()
    stream = command(
        "kubectl",
        "create",
        "--dry-run=client",
        "--validate=false",
        "-f",
        "-",
        "-o",
        "json",
        input=manifest,
    )
    result = []
    while stream.strip():
        value, end = decoder.raw_decode(stream.lstrip())
        result.append(value)
        stream = stream.lstrip()[end:]
    return result


def render(name, archive, *args):
    """Render the prepared archive with one supported values scenario."""
    return command("helm", "template", name, archive, "--namespace", "pleey", "--skip-tests", *args)


def main():
    """Check deterministic ownership and rejected configuration combinations."""
    archive = str(Path(sys.argv[1]).resolve())
    directory = Path(sys.argv[2]).resolve()
    image_paths = (
        "backend.roles.http.image",
        "backend.roles.migrate.image",
        "frontend-web.image",
    )
    stateful_kinds = {"Cluster", "StatefulSet", "PersistentVolumeClaim"}
    digest = "sha256:" + "a" * 64
    digest_arguments = []
    for path in image_paths:
        digest_arguments.extend(("--set-string", f"{path}.tag=,{path}.digest={digest}"))
    scenarios = {
        "default": (),
        "external-services": (
            "-f",
            "charts/application/ci/external-services-values.yaml",
        ),
        "frontend-only": ("-f", "charts/application/ci/frontend-only-values.yaml"),
        "digest-only": tuple(digest_arguments),
        "migration-only": (
            "--set",
            "backend.roles.http.enabled=false,frontend-web.enabled=false,routing.enabled=false",
        ),
        "long-names": (
            "--set",
            "backend.nameOverride=" + "a" * 252 + "b",
            "--set",
            "frontend-web.nameOverride=" + "a" * 252 + "c",
            "--set",
            "postgresql.fullnameOverride=" + "p" * 50,
        ),
    }
    for scenario, args in scenarios.items():
        name = "r" * 53 if scenario == "long-names" else "pleey"
        manifest = render(name, archive, *args)
        assert manifest == render(name, archive, *args), f"Nondeterministic rendering: {scenario}"
        path = directory / f"render-{scenario}.yaml"
        path.write_text(manifest)
        objects = resources(manifest)
        identities = [
            (
                r["apiVersion"],
                r["kind"],
                r["metadata"].get("namespace", "pleey"),
                r["metadata"]["name"],
            )
            for r in objects
        ]
        assert len(identities) == len(set(identities)), f"Duplicate resource: {scenario}"
        assert not any(
            r["kind"]
            in (
                "CustomResourceDefinition",
                "ClusterRole",
                "ClusterRoleBinding",
                "Ingress",
            )
            for r in objects
        )
        if scenario in ("external-services", "frontend-only"):
            assert not any(r["kind"] in stateful_kinds for r in objects)
        if scenario == "frontend-only":
            assert not any(r["kind"] == "Job" for r in objects)
        command("scripts/validate-chart-render.sh", str(path), str(directory))
        print(f"Validated deterministic {scenario}: {len(objects)} resources.", flush=True)

    for args in [
        ("--set", "postgresql.fullnameOverride=" + "p" * 51),
        (
            "--set",
            "backend.roles.http.replicas=2",
        ),  # Current Socket.IO runtime has one owner.
        ("--set", "backend.config.env.TYPO=true"),
        ("--set", "routing.hostname=other.example.com"),
        ("--set", "backend.roles.future.enabled=true"),
        ("--set", "networkPolicy.externalEgress[0].to[0].ipBlock.cidr=0.0.0.0/0"),
        *(("--set-string", f"{path}.tag=,{path}.digest=") for path in image_paths),
    ]:
        result = subprocess.run(
            ["helm", "template", "pleey", archive, *args],
            capture_output=True,
            text=True,
            check=False,
        )
        assert result.returncode != 0, f"Invalid settings were accepted: {args}"
    print("Invalid application settings rejected.")


if __name__ == "__main__":
    main()

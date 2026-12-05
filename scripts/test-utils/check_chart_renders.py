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


def check_credentials(scenario, workloads):
    """Keep role-specific secrets out of unrelated processes."""
    expected_roles = {"backend-http", "backend-realtime", "backend-worker"}
    if scenario == "bundle":
        expected_roles = {"backend-bundle"}
    assert set(workloads) == expected_roles
    for role, pod in workloads.items():
        environment = pod["containers"][0]["env"]
        exposed = {item["name"] for item in environment if item["name"].endswith("_FILE")}
        required = {"DATABASE_URL_FILE"}
        if role != "backend-worker":
            required.add("BETTER_AUTH_SECRET_FILE")
        if scenario in ("capabilities", "external-services"):
            required.update(
                {
                    "MEDIA_STORAGE_ACCESS_KEY_ID_FILE",
                    "MEDIA_STORAGE_SECRET_ACCESS_KEY_FILE",
                }
            )
            if role == "backend-http":
                required.update({"CAP_SECRET_FILE", "VALKEY_URL_FILE"})
            if role == "backend-worker":
                required.update({"SMTP_USER_FILE", "SMTP_PASSWORD_FILE"})
        assert exposed == required, f"Unexpected credentials for {scenario}/{role}: {exposed}"


def check_resources(scenario, objects):
    """Check release ownership and capability-dependent resources."""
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
    shared = {"CustomResourceDefinition", "ClusterRole", "ClusterRoleBinding", "Ingress"}
    assert not any(r["kind"] in shared for r in objects)
    if scenario in ("external-services", "frontend-only"):
        stateful = {"Cluster", "StatefulSet", "PersistentVolumeClaim"}
        assert not any(r["kind"] in stateful for r in objects)
    if scenario == "frontend-only":
        assert not any(r["kind"] == "Job" for r in objects)
    workloads = {
        r["metadata"]["labels"]["app.kubernetes.io/name"]: r["spec"]["template"]["spec"]
        for r in objects
        if r["kind"] == "Deployment"
        and r["metadata"].get("labels", {}).get("app.kubernetes.io/name", "").startswith("backend-")
    }
    if scenario in ("default", "bundle", "capabilities", "external-services"):
        check_credentials(scenario, workloads)
    if scenario in ("default", "bundle"):
        names = [r["metadata"]["name"] for r in objects]
        assert not any("seaweedfs" in name or "valkey" in name for name in names)
    if scenario == "migration-only":
        assert not workloads


def main():
    """Check deterministic ownership and rejected configuration combinations."""
    archive = str(Path(sys.argv[1]).resolve())
    directory = Path(sys.argv[2]).resolve()
    image_paths = (
        "backend.roles.http.image",
        "backend.roles.realtime.image",
        "backend.roles.worker.image",
        "backend.roles.bundle.image",
        "backend.roles.admin.image",
        "backend.roles.migrate.image",
        "frontend-web.image",
    )
    digest = "sha256:" + "a" * 64
    digest_arguments = []
    for path in image_paths:
        digest_arguments.extend(("--set-string", f"{path}.tag=,{path}.digest={digest}"))
    scenarios = {
        "default": (),
        "capabilities": ("-f", "charts/application/ci/capabilities-values.yaml"),
        "bundle": (
            "--set",
            (
                "backend.roles.http.enabled=false,backend.roles.realtime.enabled=false,"
                "backend.roles.worker.enabled=false,backend.roles.bundle.enabled=true"
            ),
        ),
        "replicated-http-and-worker": (
            "--set",
            "backend.roles.http.replicas=2,backend.roles.worker.replicas=2",
        ),
        "external-services": (
            "-f",
            "charts/application/ci/capabilities-values.yaml",
            "-f",
            "charts/application/ci/external-services-values.yaml",
        ),
        "frontend-only": ("-f", "charts/application/ci/frontend-only-values.yaml"),
        "digest-only": tuple(digest_arguments),
        "migration-only": (
            "--set",
            (
                "backend.roles.http.enabled=false,backend.roles.realtime.enabled=false,"
                "backend.roles.worker.enabled=false,"
                "frontend-web.enabled=false,routing.enabled=false"
            ),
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
        check_resources(scenario, objects)
        command("scripts/validate-chart-render.sh", str(path), str(directory))
        print(f"Validated deterministic {scenario}: {len(objects)} resources.", flush=True)

    for args in [
        ("--set", "postgresql.fullnameOverride=" + "p" * 51),
        (
            "--set",
            "backend.roles.realtime.replicas=2",
        ),  # Distributed-party ownership is introduced in Phase 04.
        ("--set", "backend.roles.bundle.replicas=2"),
        ("--set", "backend.roles.bundle.enabled=true"),
        ("--set-string", "backend.config.environment.PLEEY_CAPABILITY_CAPTCHA=true"),
        ("--set-string", "backend.config.environment.PLEEY_CAPABILITY_MEDIA=true"),
        (
            "--set-string",
            "backend.config.environment.PLEEY_CAPABILITY_DISTRIBUTED_PARTIES=true",
        ),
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

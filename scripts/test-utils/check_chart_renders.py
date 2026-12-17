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
    roles = {pod["containers"][0]["name"] for pod in workloads.values()}
    expected_roles = {"backend-http", "backend-realtime", "backend-worker"}
    if scenario.startswith("distributed"):
        expected_roles.update({"backend-coordination", "backend-fleet-control"})
    if scenario == "bundle":
        expected_roles = {"backend-bundle"}
    assert roles == expected_roles
    for name, pod in workloads.items():
        role = pod["containers"][0]["name"]
        environment = pod["containers"][0]["env"]
        names = [item["name"] for item in environment]
        assert len(names) == len(set(names)), f"Duplicate environment settings for {name}"
        queues = next(
            (item["value"].split(",") for item in environment if item["name"] == "WORKER_QUEUES"),
            [],
        )
        exposed = {item["name"] for item in environment if item["name"].endswith("_FILE")}
        required = {"DATABASE_URL_FILE"}
        if role in ("backend-http", "backend-realtime", "backend-bundle"):
            required.add("BETTER_AUTH_SECRET_FILE")
        if scenario.startswith("distributed"):
            if role in ("backend-http", "backend-realtime"):
                required.add("VALKEY_URL_FILE")
            if role in ("backend-realtime", "backend-coordination", "backend-fleet-control"):
                required.add("FLEET_CONTROL_TOKEN_FILE")
        if scenario in (
            "capabilities",
            "external-services",
            "media-only",
            "imports-only",
        ) and (role == "backend-http" or set(queues) & {"maintenance", "media", "imports"}):
            required.update(
                {
                    "FILE_STORAGE_S3_ACCESS_KEY_ID_FILE",
                    "FILE_STORAGE_S3_SECRET_ACCESS_KEY_FILE",
                }
            )
        if scenario in ("capabilities", "external-services"):
            if role == "backend-http":
                required.update({"CAP_SECRET_FILE", "VALKEY_URL_FILE"})
            if "email" in queues:
                required.update({"SMTP_USER_FILE", "SMTP_PASSWORD_FILE"})
        assert exposed == required, f"Unexpected credentials for {scenario}/{name}: {exposed}"


def check_distributed_resources(scenario, objects, workloads):
    """Check native distributed controllers and their credential boundaries."""
    check_credentials(scenario, workloads)
    controllers = {r["kind"]: r for r in objects if r["kind"] in ("CloneSet", "WorkerDeployment")}
    assert set(controllers) == {"CloneSet", "WorkerDeployment"}
    fleet = next(
        resource
        for resource in objects
        if resource["kind"] == "Deployment"
        if resource["metadata"]["name"].endswith("-fleet-control")
    )
    assert fleet["spec"]["replicas"] == 1 and fleet["spec"]["strategy"]["type"] == "Recreate"
    for name, pod in workloads.items():
        native_credentials = [v for v in pod["volumes"] if v["name"] == "kubernetes-api"]
        assert bool(native_credentials) == name.endswith("-fleet-control")
        assert pod["automountServiceAccountToken"] is False
    hook = controllers["CloneSet"]["spec"]["lifecycle"]["preDelete"]
    assert hook == {"labelsHandler": {"pleey.io/drain-required": "true"}, "markPodNotReady": False}
    realtime = controllers["CloneSet"]["spec"]["template"]["spec"]["containers"][0]
    assert "preStop" in realtime["lifecycle"]
    coordinator = controllers["WorkerDeployment"]["spec"]["deployment"]
    coordinator_environment = coordinator["template"]["spec"]["containers"][0]["env"]
    assert not {
        "TEMPORAL_ADDRESS",
        "TEMPORAL_NAMESPACE",
        "TEMPORAL_DEPLOYMENT_NAME",
        "TEMPORAL_WORKER_BUILD_ID",
        "TEMPORAL_TLS",
    } & {v["name"] for v in coordinator_environment}
    if scenario == "distributed-autoscaling":
        assert "replicas" not in controllers["CloneSet"]["spec"]
        assert "replicas" not in controllers["WorkerDeployment"]["spec"]["deployment"]
        assert len([r for r in objects if r["kind"] == "HorizontalPodAutoscaler"]) == 1
        assert len([r for r in objects if r["kind"] == "WorkerResourceTemplate"]) == 1


def check_worker_scaling(scenario, objects, workloads):
    """Fixed pools keep their counts without activating persisted observations."""
    if scenario in ("default", "capabilities", "bundle"):
        assert not any(r["kind"] == "HorizontalPodAutoscaler" for r in objects)
        for pod in workloads.values():
            env_names = {v["name"] for v in pod["containers"][0]["env"]}
            assert "WORKER_QUEUE_STATS_ENABLED" not in env_names
    if scenario not in ("default", "worker-autoscaling"):
        return
    name = "pleey-backend-worker-maintenance"
    [worker] = [r for r in objects if r["kind"] == "Deployment" and r["metadata"]["name"] == name]
    if scenario == "default":
        assert worker["spec"]["replicas"] == 1
        return
    assert "replicas" not in worker["spec"]
    [hpa] = [r["spec"] for r in objects if r["kind"] == "HorizontalPodAutoscaler"]
    assert hpa["scaleTargetRef"] == {"apiVersion": "apps/v1", "kind": "Deployment", "name": name}
    for workload, pod in workloads.items():
        env = {v["name"]: v.get("value") for v in pod["containers"][0]["env"]}
        supervisor = pod["containers"][0]["name"] in ("backend-worker", "backend-realtime")
        assert (env.get("WORKER_QUEUE_STATS_ENABLED") == "true") == supervisor
        assert (env.get("AUTOSCALING_METRICS_ENABLED") == "true") == (workload == name)
        if workload == name:
            [metric] = hpa["metrics"]
            external = metric["external"]
            assert external["metric"]["selector"]["matchLabels"] == {
                "worker_pool": env["WORKER_POOL"],
                "worker_bindings": env["WORKER_BINDINGS"],
            }
            assert external["target"]["type"] == "AverageValue"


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
    shared = {
        "CustomResourceDefinition",
        "ClusterRole",
        "ClusterRoleBinding",
        "Ingress",
    }
    assert not any(r["kind"] in shared for r in objects)
    if scenario in ("external-services", "frontend-only"):
        stateful = {"Cluster", "StatefulSet", "PersistentVolumeClaim"}
        assert not any(r["kind"] in stateful for r in objects)
    if scenario == "frontend-only":
        assert not any(r["kind"] == "Job" for r in objects)
    workloads = {
        r["metadata"]["name"]: r["spec"]["template"]["spec"]
        for r in objects
        if r["kind"] in ("Deployment", "CloneSet")
        and r["metadata"].get("labels", {}).get("app.kubernetes.io/name", "").startswith("backend-")
    }
    workloads.update(
        {
            resource["metadata"]["name"]: resource["spec"]["deployment"]["template"]["spec"]
            for resource in objects
            if resource["kind"] == "WorkerDeployment"
        }
    )
    if scenario.startswith("distributed"):
        check_distributed_resources(scenario, objects, workloads)
    check_worker_scaling(scenario, objects, workloads)
    if scenario in (
        "default",
        "bundle",
        "capabilities",
        "external-services",
        "media-only",
        "imports-only",
        "filesystem",
    ):
        check_credentials(scenario, workloads)
    if scenario in ("default", "bundle", "filesystem"):
        names = [r["metadata"]["name"] for r in objects]
        assert not any("seaweedfs" in name or "valkey" in name for name in names)
    if scenario in ("media-only", "imports-only"):
        names = [r["metadata"]["name"] for r in objects]
        assert any("storage-initialize" in name for name in names)
        assert not any("valkey" in name for name in names)
        for pod in workloads.values():
            environment = pod["containers"][0]["env"]
            queue_list = next(
                (entry["value"] for entry in environment if entry["name"] == "WORKER_QUEUES"),
                "",
            )
            assert queue_list in ("", "maintenance", scenario.removesuffix("-only"))
    if scenario == "filesystem":
        for pod in workloads.values():
            role = pod["containers"][0]["name"]
            volumes = [volume for volume in pod["volumes"] if "persistentVolumeClaim" in volume]
            assert len(volumes) == (0 if role == "backend-realtime" else 1)
            for volume in volumes:
                assert volume["persistentVolumeClaim"]["claimName"] == "qualified-files"
    if scenario == "upgrade-only":
        assert not workloads
    check_upgrade_storage(scenario, objects)


def check_upgrade_storage(scenario, objects):
    """Keep upgrade storage available independently of serving capabilities."""
    upgrades = [
        r["spec"]["template"]["spec"]
        for r in objects
        if r["kind"] == "Job"
        if r["metadata"].get("labels", {}).get("app.kubernetes.io/name") == "upgrade"
    ]
    if scenario in ("s3-upgrade", "filesystem-upgrade", "filesystem"):
        assert len(upgrades) == 1
        pod = upgrades[0]
        if scenario == "s3-upgrade":
            environment = pod["containers"][0]["env"]
            credentials = {item["name"] for item in environment if item["name"].endswith("_FILE")}
            assert credentials == {
                "DATABASE_URL_FILE",
                "FILE_STORAGE_S3_ACCESS_KEY_ID_FILE",
                "FILE_STORAGE_S3_SECRET_ACCESS_KEY_FILE",
            }
        else:
            assert any(
                volume.get("persistentVolumeClaim", {}).get("claimName") == "qualified-files"
                for volume in pod["volumes"]
            )


def storage_scenarios(directory):
    """Prepare supported capability/provider combinations using scoped chart settings."""
    scenarios = {}
    for scenario, capabilities, provider in [
        ("media-only", ["media"], "s3"),
        ("imports-only", ["imports"], "s3"),
        ("filesystem", ["media", "imports"], "filesystem"),
        ("s3-upgrade", [], "s3"),
        ("filesystem-upgrade", [], "filesystem"),
    ]:
        configuration = {
            "environment": {
                **{f"PLEEY_CAPABILITY_{name.upper()}": "true" for name in capabilities},
                "FILE_STORAGE_PROVIDER": provider,
            },
        }
        if provider == "s3":
            configuration["secrets"] = {
                name: {"name": "pleey-runtime", "key": name}
                for name in (
                    "FILE_STORAGE_S3_ACCESS_KEY_ID",
                    "FILE_STORAGE_S3_SECRET_ACCESS_KEY",
                )
            }
        else:
            configuration["environment"]["FILE_STORAGE_FILESYSTEM_ROOT"] = "/data/files"
            configuration["fileStorageVolume"] = {
                "existingClaim": "qualified-files",
                "mountPath": "/data/files",
            }
        if scenario == "s3-upgrade":
            configuration["secrets"]["OTEL_EXPORTER_OTLP_HEADERS"] = {
                "name": "unrelated-telemetry",
                "key": "headers",
            }
        path = directory / f"values-{scenario}.json"
        path.write_text(
            json.dumps(
                {
                    "backend": {
                        "config": configuration,
                        "roles": {
                            "worker": {
                                "pools": {
                                    name: {
                                        "queues": [name],
                                        "replicas": 1,
                                        "concurrency": {name: 1},
                                    }
                                    for name in capabilities
                                }
                            }
                        },
                    },
                    "seaweedfs": {"enabled": provider == "s3"},
                }
            )
        )
        scenarios[scenario] = ("-f", str(path))
    return scenarios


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
        "backend.roles.coordination.image",
        "backend.roles.fleet-control.image",
        "backend.roles.upgrade.image",
        "frontend-web.image",
    )
    digest = "sha256:" + "a" * 64
    digest_arguments = []
    for path in image_paths:
        digest_arguments.extend(("--set-string", f"{path}.tag=,{path}.digest={digest}"))
    worker_scaling = ("-f", "charts/application/ci/worker-autoscaling-values.yaml")
    scenarios = {
        "worker-autoscaling": worker_scaling,
        "default": (),
        "distributed": ("-f", "charts/application/ci/distributed-values.yaml"),
        "distributed-bundled": (
            "-f",
            "charts/application/ci/distributed-values.yaml",
            "-f",
            "charts/application/ci/distributed-bundled-values.yaml",
        ),
        "distributed-autoscaling": (
            "-f",
            "charts/application/ci/distributed-values.yaml",
            "--set",
            "backend.roles.realtime.autoscaling.enabled=true",
            "--set",
            "backend.roles.coordination.autoscaling.enabled=true",
            "--set-string",
            (
                "backend.config.environment.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT="
                "http://metrics.monitoring:4318/v1/metrics"
            ),
        ),
        **storage_scenarios(directory),
        "capabilities": (
            "-f",
            "charts/application/ci/capabilities-values.yaml",
            "--set-string",
            (
                "backend.config.environment.FILE_STORAGE_S3_ENDPOINT="
                "http://pleey-seaweedfs-s3.pleey.svc.cluster.local:8333"
            ),
        ),
        "bundle": (
            "--set",
            (
                "backend.roles.http.enabled=false,backend.roles.realtime.enabled=false,"
                "backend.roles.worker.enabled=false,backend.roles.bundle.enabled=true"
            ),
        ),
        "replicated-http-and-worker": (
            "--set",
            "backend.roles.http.replicas=2,backend.roles.worker.pools.maintenance.replicas=2",
        ),
        "external-services": (
            "-f",
            "charts/application/ci/capabilities-values.yaml",
            "-f",
            "charts/application/ci/external-services-values.yaml",
        ),
        "frontend-only": ("-f", "charts/application/ci/frontend-only-values.yaml"),
        "digest-only": tuple(digest_arguments),
        "upgrade-only": (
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
        ("--set", "backend.roles.worker.enabled=false"),
        *(
            ("-f", "charts/application/ci/capabilities-values.yaml", "--set", setting)
            for setting in (
                "backend.roles.worker.enabled=false",
                "seaweedfs.namespaceOverride=elsewhere",
                "seaweedfs.s3.enabled=false,seaweedfs.filer.s3.enabled=false",
                "routing.media.serviceName=another-service",
            )
        ),
        *(
            (
                "-f",
                "charts/application/ci/capabilities-values.yaml",
                "--set-string",
                f"backend.config.environment.FILE_STORAGE_S3_ENDPOINT={endpoint}",
            )
            for endpoint in (
                "https://pleey-seaweedfs-s3.storage.example.org",
                "https://storage.example.org/pleey-seaweedfs-s3",
                "http://pleey-seaweedfs-s3.other.svc:8333",
            )
        ),
        *(
            (*worker_scaling, "--set", setting)
            for setting in (
                "backend.roles.worker.enabled=false",
                "backend.roles.worker.pools.maintenance.replicas=2",
                "backend.roles.worker.pools.maintenance.autoscaling.minReplicas=0",
                "backend.roles.worker.pools.maintenance.autoscaling.minReplicas=5",
                "backend.roles.worker.pools.maintenance.autoscaling.targetJobsPerReplica=0",
                "backend.config.environment.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT=",
                "backend.config.databaseConnectionBudget.maxConnections=101",
                "backend.config.databaseConnectionBudget.maxConnections=74",
                "backend.roles.worker.pools.maintenance.databaseMaxConnections=11",
            )
        ),
        (
            "-f",
            "charts/application/ci/capabilities-values.yaml",
            "--set",
            "backend.roles.worker.pools.media=null",
            "--set",
            "backend.roles.worker.pools.maintenance.queues[1]=media",
        ),
        ("--set", "postgresql.fullnameOverride=" + "p" * 51),
        (
            "--set",
            "backend.roles.realtime.replicas=2",
        ),  # Multiple realtime processes require the distributed capability.
        ("--set", "backend.roles.realtime.autoscaling.enabled=true"),
        ("--set", "backend.roles.fleet-control.enabled=true"),
        ("--set", "backend.roles.coordination.enabled=true"),
        (
            "-f",
            "charts/application/ci/distributed-values.yaml",
            "--set",
            "backend.roles.fleet-control.replicas=2",
        ),
        (
            "-f",
            "charts/application/ci/distributed-values.yaml",
            "--set",
            "backend.roles.worker.pools.coordination.queues[1]=maintenance",
        ),
        ("--set", "backend.roles.bundle.replicas=2"),
        ("--set", "backend.roles.bundle.enabled=true"),
        (
            "--set",
            (
                "backend.roles.worker.pools.duplicate.queues[0]=maintenance,"
                "backend.roles.worker.pools.duplicate.replicas=1"
            ),
        ),
        ("--set", "backend.roles.worker.pools.maintenance.queues[0]=media"),
        ("--set", "backend.roles.worker.pools.maintenance.concurrency.imports=2"),
        ("--set", "seaweedfs.enabled=true,backend.roles.upgrade.enabled=false"),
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

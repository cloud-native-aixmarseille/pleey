#!/usr/bin/env bash
set -euo pipefail
directory="${1:?Provide the private cluster-test directory}"
: "${KUBECONFIG:?Provide the isolated test kubeconfig}"
mkdir -p "$directory"
# The application fixture owns its namespace, including Gateway access and Pod Security labels.
kubectl get namespace pleey >/dev/null
helm repo add openkruise https://openkruise.github.io/charts/
helm upgrade --install kruise openkruise/kruise --version 1.9.3 --namespace kruise-system --create-namespace \
	--server-side=false \
	--set installation.createNamespace=false --set manager.replicas=1 \
	--set-string featureGates=KruiseDaemon=false --wait --timeout 5m
kubectl create namespace temporal-system --dry-run=client -o yaml | kubectl apply -f -
helm upgrade --install temporal-worker-controller-crds oci://docker.io/temporalio/temporal-worker-controller-crds \
	--version 0.35.0 --namespace temporal-system
# Test-only self-signed certificate. Production reuses the cluster's certificate
# provisioning and rotation; no cert-manager dependency is imposed by Pleey.
openssl req -x509 -newkey rsa:2048 -nodes -days 2 \
	-keyout "$directory/controller-tls.key" -out "$directory/controller-tls.crt" \
	-subj /CN=temporal-worker-controller-webhook-service.temporal-system.svc \
	-addext subjectAltName=DNS:temporal-worker-controller-webhook-service.temporal-system.svc \
	>"$directory/controller-certificate.log" 2>&1
chmod 600 "$directory/controller-tls.key"
kubectl create secret tls webhook-server-cert --namespace temporal-system \
	--key="$directory/controller-tls.key" --cert="$directory/controller-tls.crt" --dry-run=client -o yaml | kubectl apply -f -
python3 - "$directory" <<'PY'
import base64
import json
import sys
from pathlib import Path

directory = Path(sys.argv[1])
settings = {
    "replicas": 1,
    "rbac": {"restrictWatchNamespaces": ["pleey"], "createEndUserRoles": False},
    "webhook": {"enabled": True},
    "certmanager": {
        "enabled": False,
        "caBundle": base64.b64encode((directory / "controller-tls.crt").read_bytes()).decode(),
    },
}
(directory / "temporal-controller.json").write_text(json.dumps(settings))
PY
helm upgrade --install temporal-worker-controller oci://docker.io/temporalio/temporal-worker-controller \
	--version 0.35.0 --namespace temporal-system -f "$directory/temporal-controller.json" --wait --timeout 5m
kubectl wait --for=condition=Established --timeout=60s \
	crd/clonesets.apps.kruise.io crd/connections.temporal.io \
	crd/workerdeployments.temporal.io crd/workerresourcetemplates.temporal.io

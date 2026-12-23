#!/usr/bin/env bash
set -euo pipefail
directory="${1:?Provide the private test directory}"
cluster="${2:?Provide the unique test cluster name}"
: "${KUBECONFIG:?Provide the isolated test kubeconfig}"
kubernetes_version="$(kubectl version --client -o json | node -e 'let s="";process.stdin.on("data",x=>s+=x).on("end",()=>process.stdout.write(JSON.parse(s).clientVersion.gitVersion))')"
node_image="pleey-test-kind:${kubernetes_version#v}"
if ! docker image inspect "$node_image" >/dev/null 2>&1; then
	kind build node-image "$kubernetes_version" --type release --image "$node_image"
fi
cat >"$directory/kind.yaml" <<'YAML'
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
networking:
  disableDefaultCNI: true
nodes:
  - role: control-plane
YAML
kind create cluster --name "$cluster" --image "$node_image" --config "$directory/kind.yaml" --kubeconfig "$KUBECONFIG"
helm install cilium oci://quay.io/cilium/charts/cilium --version 1.20.5 \
	--namespace kube-system --set ipam.mode=kubernetes --set operator.replicas=1 --wait --timeout 5m
kubectl apply -f https://github.com/kubernetes-sigs/gateway-api/releases/download/v1.7.0/standard-install.yaml
helm install cnpg oci://ghcr.io/cloudnative-pg/charts/cloudnative-pg --version 0.29.2 \
	--namespace cnpg-system --create-namespace --wait --timeout 5m
helm repo add traefik https://traefik.github.io/charts
helm install traefik traefik/traefik --version 43.0.0 --namespace traefik --create-namespace \
	--set providers.kubernetesCRD.enabled=false --set providers.kubernetesIngress.enabled=false \
	--set providers.kubernetesGateway.enabled=true --set gateway.enabled=false \
	--set ingressRoute.dashboard.enabled=false --set service.spec.type=ClusterIP --wait --timeout 5m
kubectl wait --for=condition=Established --timeout=60s \
	crd/clusters.postgresql.cnpg.io crd/gateways.gateway.networking.k8s.io crd/httproutes.gateway.networking.k8s.io

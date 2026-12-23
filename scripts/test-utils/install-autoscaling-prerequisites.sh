#!/usr/bin/env bash
set -euo pipefail
directory="${1:?Provide the private cluster-test directory}"
: "${KUBECONFIG:?Provide the isolated test kubeconfig}"
# Qualification cluster only. Existing installations merge the rule/configuration
# fragments into their own metrics services and certificate configuration.
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo add metrics-server https://kubernetes-sigs.github.io/metrics-server/
helm upgrade --install prometheus prometheus-community/prometheus --version 31.2.0 \
	--namespace monitoring --create-namespace -f charts/prerequisites/prometheus-values.yaml \
	--set-file 'ruleFiles.pleey-demand\.rules\.yaml=charts/prerequisites/pleey-demand.rules.yaml' \
	--set server.persistentVolume.enabled=false --wait --timeout 4m >"$directory/prometheus-install.log" 2>&1
helm upgrade --install prometheus-adapter prometheus-community/prometheus-adapter --version 5.4.3 \
	--namespace monitoring -f charts/prerequisites/prometheus-adapter-values.yaml \
	--set prometheus.url=http://prometheus-server.monitoring.svc --set prometheus.port=80 \
	--set rules.default=false --set metricsRelistInterval=10s \
	--set resources.requests.cpu=50m --set resources.requests.memory=128Mi \
	--set resources.limits.cpu=500m --set resources.limits.memory=256Mi \
	--wait --timeout 3m >"$directory/prometheus-adapter-install.log" 2>&1
# Kind's kubelet has a self-signed certificate. This test-only flag is not a
# production recommendation; use the cluster's existing trusted metrics-server.
helm upgrade --install metrics-server metrics-server/metrics-server --version 3.14.0 \
	--namespace kube-system --set 'args[0]=--kubelet-insecure-tls' --wait --timeout 3m \
	>"$directory/metrics-server-install.log" 2>&1
kubectl wait --for=condition=Available --timeout=90s \
	apiservice/v1beta1.metrics.k8s.io apiservice/v1beta1.custom.metrics.k8s.io \
	apiservice/v1beta1.external.metrics.k8s.io

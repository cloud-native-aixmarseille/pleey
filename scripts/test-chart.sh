#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
archive="${1:?Provide the prepared chart archive}"
checksum="${2:?Provide its SHA-256}"
printf '%s  %s\n' "$checksum" "$archive" | sha256sum --check -
bash scripts/test-utils/check-autoscaling-rules.sh
for role in BACKEND_HTTP BACKEND_REALTIME BACKEND_WORKER BACKEND_COORDINATION BACKEND_FLEET_CONTROL BACKEND_BUNDLE BACKEND_ADMIN UPGRADE FRONTEND_WEB E2E; do
	variable="PLEEY_${role}_IMAGE"
	if [[ -z "${!variable:-}" ]]; then
		printf 'Missing %s\n' "$variable" >&2
		exit 2
	fi
done
mkdir -p .cache/chart-tests
directory="$(mktemp -d "$PWD/.cache/chart-tests/run.XXXXXXXX")"
cluster="pleey-chart-$(basename "$directory" | tr '[:upper:].' '[:lower:]-')"
export KUBECONFIG="$directory/kubeconfig"
cleanup() {
	status=$?
	if ((status != 0)); then
		kubectl get pods,jobs,events -n pleey >"$directory/diagnostics.log" 2>&1 || true
		kubectl get pods --all-namespaces -o wide >"$directory/cluster-pods.log" 2>&1 || true
		kubectl describe nodes >"$directory/node-resources.log" 2>&1 || true
		kubectl get hpa -n pleey -o yaml >"$directory/autoscaling-state.log" 2>&1 || true
		kubectl get workerdeployments -n pleey -o yaml >"$directory/worker-deployments.yaml" 2>&1 || true
		kubectl logs -n temporal-system deployment/temporal-worker-controller-manager --tail=200 >"$directory/temporal-controller.log" 2>&1 || true
		while IFS= read -r resource; do
			pod="${resource#pod/}"
			kubectl logs -n pleey "$pod" --all-containers --tail=200 >"$directory/$pod.log" 2>&1 || true
			kubectl logs -n pleey "$pod" --all-containers --previous --tail=200 >"$directory/$pod.previous.log" 2>&1 || true
		done < <(kubectl get pods -n pleey -o name)
		printf 'Chart diagnostics retained in %s\n' "$directory" >&2
	fi
	if ! kind delete cluster --name "$cluster"; then
		printf 'Could not remove task cluster %s.\n' "$cluster" >&2
		exit 1
	fi
	rm -f -- "$KUBECONFIG" "$directory/tls.key" "$directory/tls.crt" "$directory/controller-tls.key" "$directory/controller-tls.crt"
	if ((status == 0)); then rm -rf -- "$directory"; fi
	exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
./scripts/test-utils/create-kubernetes-cluster.sh "$directory" "$cluster"
for variable in PLEEY_BACKEND_HTTP_IMAGE PLEEY_BACKEND_REALTIME_IMAGE PLEEY_BACKEND_WORKER_IMAGE PLEEY_BACKEND_COORDINATION_IMAGE PLEEY_BACKEND_FLEET_CONTROL_IMAGE PLEEY_BACKEND_BUNDLE_IMAGE PLEEY_BACKEND_ADMIN_IMAGE PLEEY_UPGRADE_IMAGE PLEEY_FRONTEND_WEB_IMAGE PLEEY_E2E_IMAGE; do
	reference="${!variable}"
	if [[ "$reference" != *@sha256:* ]]; then kind load docker-image --name "$cluster" "$reference"; fi
done
node scripts/test-utils/provision-kubernetes-fixture.mjs "$directory"
./scripts/test-utils/install-distributed-controllers.sh "$directory"
python3 scripts/test-utils/check_chart_renders.py "$archive" "$directory"
helm template pleey "$archive" --skip-tests --namespace pleey -f "$directory/values.json" >"$directory/rendered.yaml"
./scripts/validate-chart-render.sh "$directory/rendered.yaml" "$directory"
scan_config="$directory/checkov.yaml"
cp .github/linters/.checkov.yaml "$scan_config"
for reference in "$PLEEY_BACKEND_HTTP_IMAGE" "$PLEEY_BACKEND_REALTIME_IMAGE" "$PLEEY_BACKEND_WORKER_IMAGE" "$PLEEY_BACKEND_COORDINATION_IMAGE" "$PLEEY_BACKEND_FLEET_CONTROL_IMAGE" "$PLEEY_BACKEND_BUNDLE_IMAGE" "$PLEEY_BACKEND_ADMIN_IMAGE" "$PLEEY_UPGRADE_IMAGE" "$PLEEY_FRONTEND_WEB_IMAGE"; do
	if [[ "$reference" != *@sha256:* ]]; then
		if [[ "${CI:-false}" == true ]]; then
			echo 'CI qualification requires published image digests.' >&2
			exit 1
		fi
		# Local Kind images have no registry digest; CI always enforces this check.
		printf '  - CKV_K8S_43\n' >>"$scan_config"
		break
	fi
done
docker run --rm --user "$(id -u):$(id -g)" \
	--volume "$PWD:/workspace:ro" --workdir /workspace --entrypoint checkov \
	ghcr.io/hoverkraft-tech/docker-base-images/super-linter:2.0.2@sha256:12dedee667b43856a9cc792628fecc4723fc0868bf8090d268981407a7402b2c \
	--framework kubernetes --config-file "${scan_config#"$PWD/"}" \
	--file "${directory#"$PWD/"}/rendered.yaml" --compact
helm install pleey "$archive" --namespace pleey -f "$directory/values.json" --wait --wait-for-jobs --timeout 5m
helm test pleey --namespace pleey --filter name=pleey-test-backend,name=pleey-test-frontend --timeout 60s
node scripts/test-utils/check-kubernetes-lifecycle.mjs "$directory" "$archive"
node scripts/test-utils/check-kubernetes-upgrade.mjs "$directory" "$archive"
node scripts/test-utils/check-kubernetes-distributed.mjs "$directory" "$archive"
node scripts/test-utils/check-kubernetes-distributed-removal.mjs "$directory" "$archive"
bash scripts/test-utils/install-autoscaling-prerequisites.sh "$directory"
node scripts/test-utils/check-kubernetes-autoscaling.mjs "$directory" "$archive"
printf '%s  %s\n' "$checksum" "$archive" | sha256sum --check -

#!/usr/bin/env bash
set -euo pipefail
manifest="${1:?Provide the rendered application manifest}"
directory="${2:?Provide the private validation directory}"
mkdir -p "$directory/schema-cache"
kubernetes_version="$(kubectl version -o json | node -e 'let s="";process.stdin.on("data",x=>s+=x).on("end",()=>process.stdout.write(JSON.parse(s).serverVersion.gitVersion.slice(1)))')"
kubeconform -strict -summary -kubernetes-version "$kubernetes_version" \
	-cache "$directory/schema-cache" -schema-location default \
	-schema-location 'charts/schemas/{{.ResourceKind}}_{{.ResourceAPIVersion}}.json' "$manifest"
kubectl apply --dry-run=server --validate=strict -f "$manifest" >"$directory/server-validation.log"

{{/* Reserve simultaneous maxima, one surge per rolling workload and overlapping Temporal versions. */}}
{{- define "pleey.backend.checkConnectionBudget" -}}
{{- $budget := required "worker autoscaling requires backend.config.databaseConnectionBudget" .Values.config.databaseConnectionBudget -}}
{{- $total := int $budget.reservedConnections -}}
{{- range $name := list "http" "realtime" "coordination" "fleet-control" -}}
{{- $role := index $.Values.roles $name -}}
{{- if $role.enabled -}}
{{- $count := int $role.replicas -}}
{{- if and $role.autoscaling $role.autoscaling.enabled -}}{{- $count = int $role.autoscaling.maxReplicas -}}{{- end -}}
{{- if or (eq $name "http") (eq $name "coordination") (and (eq $name "realtime") $.Values.roles.coordination.enabled) -}}
{{- $count = add1 $count -}}
{{- end -}}
{{- if eq $name "coordination" -}}{{- $count = mul $count (default 2 $budget.coordinationVersions) -}}{{- end -}}
{{- $total = add $total (mul $count $role.databaseMaxConnections) -}}
{{- end -}}
{{- end -}}
{{- range .Values.roles.worker.pools -}}
{{- $count := int (default 1 .replicas) -}}
{{- if .autoscaling -}}{{- $count = int .autoscaling.maxReplicas -}}{{- end -}}
{{- $total = add $total (mul (add1 $count) (default $.Values.roles.worker.databaseMaxConnections .databaseMaxConnections)) -}}
{{- end -}}
{{- if gt (int $total) (int $budget.maxConnections) -}}
{{- fail (printf "worker autoscaling requires %d PostgreSQL connections including rollout overlap and reserves, exceeding the configured %d" $total (int $budget.maxConnections)) -}}
{{- end -}}
{{- end -}}

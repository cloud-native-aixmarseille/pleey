{{- define "pleey.backend.name" -}}
{{- $name := default .Release.Name .Values.nameOverride -}}
{{- if gt (len $name) 38 -}}
{{- printf "%s-%s" ($name | trunc 29 | trimSuffix "-") ($name | sha256sum | trunc 8) -}}
{{- else -}}{{- $name -}}{{- end -}}
{{- end -}}

{{- define "pleey.backend.selector" -}}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
app.kubernetes.io/name: backend-http
{{- end -}}

{{- define "pleey.backend.workerAutoscaling" -}}
{{- $enabled := false -}}
{{- range .Values.roles.worker.pools -}}
{{- if .autoscaling -}}{{- $enabled = true -}}{{- end -}}
{{- end -}}
{{- if $enabled -}}true{{- end -}}
{{- end -}}

{{- define "pleey.backend.workerName" -}}
{{- printf "%s-backend-worker-%s" (include "pleey.backend.name" .root) .pool -}}
{{- end -}}

{{/* A previous binding must not supply a smaller queue set during a rollout. */}}
{{- define "pleey.backend.workerBindings" -}}
{{- $env := .root.Values.config.environment -}}
{{- list (sortAlpha .queues) $env.PLEEY_CAPABILITY_MEDIA $env.PLEEY_CAPABILITY_IMPORTS | toJson | sha256sum | trunc 16 -}}
{{- end -}}

{{- define "pleey.backend.labels" -}}
{{ include "pleey.backend.selector" . }}
app.kubernetes.io/part-of: pleey
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" | quote }}
{{- end -}}

{{- define "pleey.backend.image" -}}
{{- if .digest -}}{{ printf "%s@%s" .repository .digest }}{{- else -}}{{ printf "%s:%s" .repository .tag }}{{- end -}}
{{- end -}}

{{- define "pleey.backend.security" -}}
runAsNonRoot: true
runAsUser: 1000
runAsGroup: 1000
fsGroup: 1000
seccompProfile: {type: RuntimeDefault}
{{- end -}}

{{- define "pleey.backend.containerSecurity" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities: {drop: [ALL]}
{{- end -}}

{{- define "pleey.backend.roleSelector" -}}
app.kubernetes.io/instance: {{ .root.Release.Name | quote }}
app.kubernetes.io/name: backend-{{ .role }}
{{- with .pool }}
pleey.io/worker-pool: {{ . | quote }}
{{- end }}
{{- end -}}

{{- define "pleey.backend.roleSecrets" -}}
{{- $keys := list "DATABASE_URL" -}}
{{- $env := .root.Values.config.environment -}}
{{- if has .role (list "http" "realtime" "bundle" "admin") -}}
{{- $keys = append $keys "BETTER_AUTH_SECRET" -}}
{{- end -}}
{{- if and (eq $env.PLEEY_CAPABILITY_CAPTCHA "true") (has .role (list "http" "bundle")) -}}
{{- $keys = concat $keys (list "CAP_SECRET" "VALKEY_URL") -}}
{{- end -}}
{{- if eq $env.PLEEY_CAPABILITY_DISTRIBUTED_PARTIES "true" -}}
{{- if has .role (list "http" "realtime") -}}{{- $keys = append $keys "VALKEY_URL" -}}{{- end -}}
{{- if has .role (list "realtime" "coordination" "fleet-control") -}}{{- $keys = append $keys "FLEET_CONTROL_TOKEN" -}}{{- end -}}
{{- if and (hasKey .root.Values.config.secrets "TEMPORAL_API_KEY") (or (has .role (list "realtime" "fleet-control")) (and (eq .role "worker") (has "coordination" .queues))) -}}
{{- $keys = append $keys "TEMPORAL_API_KEY" -}}
{{- end -}}
{{- end -}}
{{- $storage := or (eq $env.PLEEY_CAPABILITY_MEDIA "true") (eq $env.PLEEY_CAPABILITY_IMPORTS "true") -}}
{{- if and $storage (has .role (list "http" "worker" "bundle")) -}}
{{- if or (ne .role "worker") (has "maintenance" .queues) (has "imports" .queues) (has "media" .queues) -}}
{{- if eq $env.FILE_STORAGE_PROVIDER "s3" -}}
{{- $keys = concat $keys (list "FILE_STORAGE_S3_ACCESS_KEY_ID" "FILE_STORAGE_S3_SECRET_ACCESS_KEY") -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{- if and (eq .role "upgrade") (eq $env.FILE_STORAGE_PROVIDER "s3") -}}
{{- range $name := list "FILE_STORAGE_S3_ACCESS_KEY_ID" "FILE_STORAGE_S3_SECRET_ACCESS_KEY" -}}
{{- if hasKey $.root.Values.config.secrets $name -}}{{- $keys = append $keys $name -}}{{- end -}}
{{- end -}}
{{- end -}}
{{- $selected := dict -}}
{{- range $name := uniq $keys -}}
{{- $_ := set $selected $name (required (printf "backend.config.secrets.%s is required for %s" $name $.role) (index $.root.Values.config.secrets $name)) -}}
{{- end -}}
{{- if ne .role "upgrade" -}}
{{- range $name := list "OTEL_EXPORTER_OTLP_HEADERS" "SMTP_USER" "SMTP_PASSWORD" -}}
{{- if and (hasKey $.root.Values.config.secrets $name) (or (eq $name "OTEL_EXPORTER_OTLP_HEADERS") (and (eq $env.PLEEY_CAPABILITY_EMAIL "true") (or (eq $.role "bundle") (and (eq $.role "worker") (has "email" $.queues))))) -}}
{{- $_ := set $selected $name (index $.root.Values.config.secrets $name) -}}
{{- end -}}
{{- end -}}
{{- end -}}
{{ toYaml $selected }}
{{- end -}}

{{- define "pleey.backend.environment" -}}
{{- range $name, $value := .root.Values.config.environment }}
{{- $concurrency := index (dict "MAIL_CONCURRENCY" "email" "IMPORT_CONCURRENCY" "imports" "MEDIA_PROCESSING_CONCURRENCY" "media" "COORDINATION_RELAY_CONCURRENCY" "coordination") $name | default "" }}
{{- $injected := and (eq (default "" $.role) "coordination") (has $name (list "TEMPORAL_ADDRESS" "TEMPORAL_NAMESPACE" "TEMPORAL_TLS")) }}
{{- if and (not $injected) (not (hasKey (default (dict) $.overrides) $concurrency)) }}
- name: {{ $name }}
  valueFrom:
    configMapKeyRef:
      name: {{ include "pleey.backend.name" $.root }}-backend-config
      key: {{ $name }}
{{- end }}
{{- end }}
{{- range $name, $secret := .secrets }}
- name: {{ $name }}_FILE
  value: {{ printf "/run/secrets/pleey/%s" $name | quote }}
{{- end }}
{{- end -}}

{{- define "pleey.backend.roleLabels" -}}
{{ include "pleey.backend.roleSelector" . }}
app.kubernetes.io/part-of: pleey
app.kubernetes.io/managed-by: {{ .root.Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .root.Chart.Name .root.Chart.Version | replace "+" "_" | quote }}
{{- end -}}

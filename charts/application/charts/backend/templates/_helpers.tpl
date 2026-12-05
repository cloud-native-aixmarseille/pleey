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
{{- if and (eq $env.PLEEY_CAPABILITY_MEDIA "true") (has .role (list "http" "realtime" "worker" "bundle")) -}}
{{- $keys = concat $keys (list "MEDIA_STORAGE_ACCESS_KEY_ID" "MEDIA_STORAGE_SECRET_ACCESS_KEY") -}}
{{- end -}}
{{- $selected := dict -}}
{{- range $name := $keys -}}
{{- $_ := set $selected $name (required (printf "backend.config.secrets.%s is required for %s" $name $.role) (index $.root.Values.config.secrets $name)) -}}
{{- end -}}
{{- range $name := list "OTEL_EXPORTER_OTLP_HEADERS" "SMTP_USER" "SMTP_PASSWORD" -}}
{{- if and (hasKey $.root.Values.config.secrets $name) (or (eq $name "OTEL_EXPORTER_OTLP_HEADERS") (and (eq $env.PLEEY_CAPABILITY_EMAIL "true") (has $.role (list "worker" "bundle")))) -}}
{{- $_ := set $selected $name (index $.root.Values.config.secrets $name) -}}
{{- end -}}
{{- end -}}
{{ toYaml $selected }}
{{- end -}}

{{- define "pleey.backend.environment" -}}
{{- range $name, $value := .root.Values.config.environment }}
- name: {{ $name }}
  valueFrom:
    configMapKeyRef:
      name: {{ include "pleey.backend.name" $.root }}-backend-config
      key: {{ $name }}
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

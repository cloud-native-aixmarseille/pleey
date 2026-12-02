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

{{- define "pleey.backend.environment" -}}
{{- range $name, $value := .Values.config.environment }}
- name: {{ $name }}
  valueFrom:
    configMapKeyRef:
      name: {{ include "pleey.backend.name" $ }}-backend-config
      key: {{ $name }}
{{- end }}
{{- range $name, $secret := .Values.config.secrets }}
- name: {{ $name }}_FILE
  value: {{ printf "/run/secrets/pleey/%s" $name | quote }}
{{- end }}
{{- end -}}

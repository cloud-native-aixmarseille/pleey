{{- define "pleey.backend.servingPod" -}}
{{- $root := .root -}}
{{- $name := .role -}}
{{- $role := .settings -}}
{{- $pool := default (dict) .poolSettings -}}
{{- $poolName := default "" .pool -}}
{{- $context := dict "root" $root "role" $name "pool" $poolName "queues" (default (list) $pool.queues) -}}
{{- $secrets := include "pleey.backend.roleSecrets" $context | fromYaml -}}
{{- $distributed := eq $root.Values.config.environment.PLEEY_CAPABILITY_DISTRIBUTED_PARTIES "true" -}}
metadata:
  labels:
    {{- include "pleey.backend.roleSelector" $context | nindent 4 }}
    app.kubernetes.io/part-of: pleey
    {{- if and $distributed (eq $name "realtime") }}
    pleey.io/drain-required: "true"
    {{- end }}
  annotations:
    {{- with $role.podAnnotations }}
    {{- toYaml . | nindent 4 }}
    {{- end }}
    checksum/config: {{ toJson $root.Values.config.environment | sha256sum | quote }}
    checksum/secret-references: {{ toJson (dict "secrets" $root.Values.config.secrets "caBundleSecret" $root.Values.config.caBundleSecret) | sha256sum | quote }}
    pleey.io/secret-revision: {{ $root.Values.config.secretRevision | quote }}
spec:
  serviceAccountName: {{ include "pleey.backend.name" $root }}-backend{{ if eq $name "fleet-control" }}-fleet-control{{ end }}
  automountServiceAccountToken: false
  securityContext:
    {{- include "pleey.backend.security" . | nindent 4 }}
  terminationGracePeriodSeconds: {{ $role.terminationGracePeriodSeconds }}
  {{- with $root.Values.imagePullSecrets }}
  imagePullSecrets: {{ toYaml . | nindent 4 }}
  {{- end }}
  nodeSelector: {{ toYaml $role.nodeSelector | nindent 4 }}
  tolerations: {{ toYaml $role.tolerations | nindent 4 }}
  affinity: {{ toYaml $role.affinity | nindent 4 }}
  topologySpreadConstraints: {{ toYaml $role.topologySpreadConstraints | nindent 4 }}
  containers:
    - name: backend-{{ $name }}
      image: {{ include "pleey.backend.image" $role.image | quote }}
      imagePullPolicy: {{ $role.image.pullPolicy }}
      securityContext:
        {{- include "pleey.backend.containerSecurity" . | nindent 8 }}
      ports:
        - {name: http, containerPort: 3000}
        {{- if or (eq $name "realtime") (eq $name "bundle") }}
        - {name: realtime, containerPort: 3001}
        {{- end }}
      env:
        {{- if and (has $name (list "worker" "realtime")) (include "pleey.backend.workerAutoscaling" $root) }}
        - name: WORKER_QUEUE_STATS_ENABLED
          value: "true"
        {{- end }}
        {{- if or $pool.autoscaling (and (hasKey $role "autoscaling") $role.autoscaling.enabled) }}
        - name: AUTOSCALING_METRICS_ENABLED
          value: "true"
        - name: POD_NAME
          valueFrom: {fieldRef: {fieldPath: metadata.name}}
        - name: POD_NAMESPACE
          valueFrom: {fieldRef: {fieldPath: metadata.namespace}}
        {{- if $pool.autoscaling }}
        - name: WORKER_POOL
          value: {{ include "pleey.backend.workerName" $context | quote }}
        - name: WORKER_BINDINGS
          value: {{ include "pleey.backend.workerBindings" $context | quote }}
        {{- end }}
        {{- end }}
        {{- if $poolName }}
        - name: WORKER_QUEUES
          value: {{ join "," $pool.queues | quote }}
        {{- range $key, $value := $pool.concurrency }}
        - name: {{ index (dict "email" "MAIL_CONCURRENCY" "imports" "IMPORT_CONCURRENCY" "media" "MEDIA_PROCESSING_CONCURRENCY" "coordination" "COORDINATION_RELAY_CONCURRENCY") $key }}
          value: {{ $value | quote }}
        {{- end }}
        {{- end }}
        - name: DATABASE_MAX_CONNECTIONS
          value: {{ $role.databaseMaxConnections | quote }}
        {{- if $root.Values.config.caBundleSecret }}
        - name: NODE_EXTRA_CA_CERTS
          value: /etc/pleey/ca-bundle.pem
        {{- end }}
        {{- include "pleey.backend.environment" (dict "root" $root "role" $name "secrets" $secrets "overrides" (default (dict) $pool.concurrency)) | nindent 8 }}
        {{- if $distributed }}
        {{- if ne $name "coordination" }}
        - name: TEMPORAL_DEPLOYMENT_NAME
          value: {{ $root.Release.Namespace }}/{{ include "pleey.backend.name" $root }}-coordination
        {{- end }}
        - name: FLEET_CONTROL_URL
          value: http://{{ include "pleey.backend.name" $root }}-backend-fleet-control:3000
        {{- if eq $name "fleet-control" }}
        - name: FLEET_PLATFORM
          value: kubernetes
        - name: POD_NAMESPACE
          valueFrom: {fieldRef: {fieldPath: metadata.namespace}}
        - name: FLEET_RELEASE_NAME
          value: {{ $root.Release.Name | quote }}
        - name: FLEET_GATEWAY_NAME
          value: {{ $root.Values.config.fleetGateway.name | quote }}
        - name: FLEET_GATEWAY_NAMESPACE
          value: {{ $root.Values.config.fleetGateway.namespace | quote }}
        - name: FLEET_GATEWAY_SECTION
          value: {{ $root.Values.config.fleetGateway.sectionName | quote }}
        {{- end }}
        {{- end }}
      resources: {{ toYaml $role.resources | nindent 8 }}
      startupProbe:
        httpGet: {path: /healthz, port: http}
        periodSeconds: 5
        timeoutSeconds: 2
        failureThreshold: 30
      livenessProbe:
        httpGet: {path: /healthz, port: http}
        periodSeconds: 10
        timeoutSeconds: 2
        failureThreshold: 3
      readinessProbe:
        httpGet: {path: /ready, port: http}
        periodSeconds: 5
        timeoutSeconds: 3
        failureThreshold: 2
      {{- if and $distributed (eq $name "realtime") }}
      lifecycle:
        preStop:
          exec:
            command: [node, node_modules/@pleey/backend-realtime/dist/commands/pre-stop.js]
      {{- end }}
      volumeMounts:
        - {name: credentials, mountPath: /run/secrets/pleey, readOnly: true}
        - {name: temporary, mountPath: /tmp}
        {{- if eq $name "fleet-control" }}
        - {name: kubernetes-api, mountPath: /var/run/secrets/kubernetes.io/serviceaccount, readOnly: true}
        {{- end }}
        {{- if and $root.Values.config.fileStorageVolume (has $name (list "http" "worker" "bundle")) }}
        - name: file-storage
          mountPath: {{ $root.Values.config.fileStorageVolume.mountPath | quote }}
          readOnly: false
        {{- end }}
        {{- if $root.Values.config.caBundleSecret }}
        - {name: trusted-ca, mountPath: /etc/pleey, readOnly: true}
        {{- end }}
  volumes:
    {{- if eq $name "fleet-control" }}
    - name: kubernetes-api
      projected:
        defaultMode: 0440
        sources:
          - serviceAccountToken: {path: token, expirationSeconds: 3600}
          - configMap:
              name: kube-root-ca.crt
              items: [{key: ca.crt, path: ca.crt}]
          - downwardAPI:
              items: [{path: namespace, fieldRef: {apiVersion: v1, fieldPath: metadata.namespace}}]
    {{- end }}
    - name: credentials
      projected:
        defaultMode: 0440
        sources:
          {{- range $name, $secret := $secrets }}
          - secret:
              name: {{ $secret.name | quote }}
              items: [{key: {{ $secret.key | quote }}, path: {{ $name | quote }}}]
          {{- end }}
    {{- with $root.Values.config.caBundleSecret }}
    - name: trusted-ca
      secret:
        secretName: {{ .name | quote }}
        items: [{key: {{ .key | quote }}, path: ca-bundle.pem}]
    {{- end }}
    {{- if and $root.Values.config.fileStorageVolume (has $name (list "http" "worker" "bundle")) }}
    - name: file-storage
      persistentVolumeClaim:
        claimName: {{ $root.Values.config.fileStorageVolume.existingClaim | quote }}
    {{- end }}
    - name: temporary
      emptyDir: {sizeLimit: 256Mi}
{{- end -}}

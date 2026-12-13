{{- define "parkpal.labels" -}}
app.kubernetes.io/name: {{ .name }}
app.kubernetes.io/part-of: parkpal
{{- end }}

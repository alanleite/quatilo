# Session preview contract

In a workspace execution file:

```yaml
steps:
  - id: validate
    session:
      skill: validate-change
      contextLimit: 100000
      preview: [3000]
```

The Orchestrator copies `session.preview` into the `session.run` payload's `session` object. Local `run-step` accepts it in the same place. The operator sets `previewHost` to the private IPv4 of the Docker host's intended LAN interface in the Runner config passed to `serve --config` or `run-step --config`. See [data model](../data-model.md) for constraints.

The preview image supplies `/bin/sh`, `sleep` and `mv`. Start the application on the requested port and bind it to `0.0.0.0` inside the session. A child command inherits `QUATILO_PREVIEW_URL_3000`; give its value to the external browser. The Runner owns these names for the declared ports: the assigned URL takes precedence over any inherited value. Do not use the browser's own `localhost`. There is no guarantee of app readiness at startup, and the URL is specific to this attempt.

Absent `previewHost` is `request-invalid` at the queue boundary. Missing, wrong or ambiguous Docker mappings or a failed handoff are `container-failed` if removal is proven; existing `container-not-removed` behavior still applies when it is not. The control listener is never a preview and remains bound to host loopback.

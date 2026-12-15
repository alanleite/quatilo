# Data model

| Field | Constraint and lifetime |
| --- | --- |
| `SessionStep.preview` | Optional list of 1–16 unique TCP port numbers, integers from 1 to 65535 excluding 4096, OpenCode's control port. Omission opts out. The execution snapshot, `session.run` payload and local Runner request use the same list and constraints. |
| `RunnerConfig.previewHost` | Optional canonical RFC 1918 IPv4 literal. No default. The operator assigns it to the intended interface of the Docker host. A preview request with no configured host is refused. |
| `ContainerSpec.preview` | Absent for an ordinary run; otherwise the configured host and the requested ports. No wildcard or fallback bind. |
| `PreviewBinding.url` | At startup Docker assigns one positive host port per requested port, on the configured address. Only one matching binding per port is accepted. The URL is `http://<host>:<assigned port>` and is passed to the entrypoint as `QUATILO_PREVIEW_URL_<container port>`. It is not persisted in a request or result. |

The container owns the mappings. Closing the attempt follows Runner cleanup; startup failures use the same removal path. A killed Runner's orphan takes the existing orphan-cleanup path.

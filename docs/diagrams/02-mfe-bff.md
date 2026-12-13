# Micro frontends and BFF

```mermaid
flowchart TB
  subgraph Host[Web host · shell]
    SH[Shell: auth, theme, router,<br/>event bus, API client]
    MF[mfe-manifest.json<br/>remote URLs at runtime]
  end
  SH --> MF
  MF --> W[mfe_wait<br/>Explore · map · ride detail]
  MF --> P[mfe_pass<br/>Book · my passes · QR]
  MF --> D[mfe_dining<br/>Menus · cart · order tracker]
  MF --> O[mfe_ops<br/>Rides · heatmap · kitchen · slots]

  W & P & D -->|/api/v1| GB[Guest BFF]
  O -->|/api/v1/ops| OB[Ops BFF]

  GB --> E1[explore module] & E2[pass module] & E3[dining module] & E4[me · auth]
  OB --> E5[ops module · RBAC staff/kitchen]
```

Rules that keep the MFEs independent:
- An MFE never imports another `@parkpal/mfe-*`. They talk through deep links or the shell event bus.
- Each MFE is built and served on its own; the host loads it from the manifest, so one can be redeployed without rebuilding the host.
- If an MFE fails to load, an error boundary shows a card and the other MFEs keep working.
- Each BFF exposes only the endpoints its audience needs; the guest BFF has no ops routes (404), and the ops BFF rejects guests (403).

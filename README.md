# Kubernetes Pod Autoscaling Workbench

This is a self-contained browser workbench that explains how API load causes Kubernetes pods to scale up and scale down.

## What it shows

- Incoming API traffic increasing and decreasing over time
- Load distributed across pods
- Per-pod CPU pressure derived from request volume
- HPA-style scale-up and scale-down decisions
- A stabilization delay before scaling down
- A terminal-style event stream showing HPA, deployment, service, and pod events

## Run it

Open `index.html` in a browser, or serve the folder locally:

```bash
cd k8s-pod-scaling-workbench
python3 -m http.server 8000
```

Then open `http://localhost:8000`.

## Controls

- Use the preset traffic patterns to trigger burst, steady, or falling traffic
- Drag the load slider to change API demand
- Pause or resume the event stream
- Reset to return to the baseline state

## Scaling model

The workbench uses a simplified HPA formula:

`desired replicas = ceil(current replicas * observed CPU / target CPU)`

It also applies:

- minimum replicas
- maximum replicas
- fast scale-up
- delayed scale-down after sustained low load

This is an educational reference, not a byte-for-byte reproduction of Kubernetes internals.

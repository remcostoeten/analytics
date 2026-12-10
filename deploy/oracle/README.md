# Spoar lab on Oracle Cloud

Runs the Spoar API on a two-node k3s cluster in Oracle Cloud's Always Free tier. Production stays on the Cloudflare Worker; this is a second install at `lab.analytics.remcostoeten.nl`.

| Path | Holds |
| --- | --- |
| `tofu/` | OpenTofu for the network and two ARM VMs (2 cores, 12 GB each, different fault domains). Cloud-init installs k3s on both and joins them |
| `k8s/platform/` | cert-manager and CloudNativePG as k3s HelmCharts, and Traefik as a DaemonSet that keeps the client IP |
| `k8s/spoar/` | Postgres (two CloudNativePG instances), the Neon HTTP proxy the API talks to, the API with migrations as an init container, the ingress with a Let's Encrypt certificate, and the jobs as CronJobs |
| `../../apps/api/Dockerfile` | The API image. The `lab-image` workflow builds it for arm64 and amd64 and pushes `ghcr.io/remcostoeten/spoar-api:poc` |

## 1. Oracle account and API key

Create an Oracle Cloud account and pick a home region with A1 capacity. Under your profile, add an API key and paste the config snippet it shows into `~/.oci/config`.

## 2. Create the VMs

```bash
cd deploy/oracle/tofu
cp terraform.tfvars.example terraform.tfvars   # fill in region, compartment, SSH key, your IP
tofu init
tofu apply
```

When `apply` fails with "Out of host capacity", set `availability_domain_index` to another domain or retry later. k3s takes a few minutes after the VMs boot.

## 3. Reach the cluster

The API server port stays closed to the internet, so kubectl goes through SSH:

```bash
$(tofu output -raw kubeconfig_command)
$(tofu output -raw tunnel_command) &
export KUBECONFIG=~/.kube/spoar-lab.yaml
kubectl get nodes
```

## 4. Install the platform

```bash
kubectl apply -k deploy/oracle/k8s/platform
kubectl -n cert-manager rollout status deploy/cert-manager-webhook
kubectl -n cnpg-system rollout status deploy/cloudnative-pg
```

## 5. Deploy Spoar

Run the `lab-image` workflow once, then make the `spoar-api` package public under the repository's packages on GitHub so the cluster can pull it.

Point an A record for `lab.analytics.remcostoeten.nl` at `tofu output server_public_ip`, with the Cloudflare proxy off so Let's Encrypt reaches the cluster.

```bash
cd deploy/oracle/k8s/spoar
cp secrets.env.example secrets.env   # IP_HASH_SECRET, BETTER_AUTH_SECRET and CRON_SECRET from openssl rand -hex 32
kubectl apply -k .
kubectl -n spoar get cluster,pods,certificate
curl https://lab.analytics.remcostoeten.nl/v2/health
```

Create the owner and a first project from inside the API pod:

```bash
kubectl -n spoar exec deploy/spoar-api -- bun scripts/setup.ts --owner your-github-login --project lab --domain example.com
```

For GitHub sign-in, add an OAuth app with the callback `https://lab.analytics.remcostoeten.nl/v2/auth/callback/github` and put its id and secret in `secrets.env`.

## Limits

- The API runs one replica. The live view keeps its subscribers in memory, so a second replica would miss events from the other pod.
- Both nodes sit in one availability domain. Losing the region takes the lab down.
- Oracle can reclaim Always Free instances that stay idle.
- The database is called `spoar`, not CloudNativePG's default `app`: Bun SQL treats a database path as a Unix socket when a folder of that name exists, and the image works in `/app`.

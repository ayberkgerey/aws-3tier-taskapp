# Task It Up: three-tier app on AWS with Terraform, Docker, and GitHub Actions

A task manager deployed as three containers on one EC2 instance in `eu-central-1`. Terraform defines the network, compute, and IAM. Every push to `main` is tested, packaged into Docker images, published to GitHub Container Registry, and rolled out to EC2 through AWS Systems Manager. There are no SSH keys or long-lived AWS access keys.

I built this project while moving from software engineering into cloud engineering. The application is deliberately small. The work is in the infrastructure, the delivery pipeline, and the security decisions around them.

![Task It Up running on EC2](screenshots/website.png)

## Contents

- [The problem](#the-problem)
- [What I built](#what-i-built)
- [Architecture](#architecture)
- [Technology stack](#technology-stack)
- [Infrastructure as code](#infrastructure-as-code)
- [Containers](#containers)
- [CI/CD pipeline](#cicd-pipeline)
- [Security decisions](#security-decisions)
- [Cost decisions](#cost-decisions)
- [Evidence](#evidence)
- [Problems I hit and how I solved them](#problems-i-hit-and-how-i-solved-them)
- [What I learned](#what-i-learned)
- [Repository structure](#repository-structure)
- [Running it](#running-it)
- [Limitations and next steps](#limitations-and-next-steps)

## The problem

As a software engineer I could write an API. I could not yet answer the questions that come after the code works on my laptop:

- How does the code get to a server without someone copying files by hand?
- How is the network around that server defined, reviewed, and recreated?
- How does a CI system deploy to AWS without storing an AWS access key?
- How do I administer a server without opening SSH to the internet?
- How do I keep the database private and its data intact across deployments?

Task It Up answers those questions end to end on a small, inexpensive setup that I can explain line by line.

## What I built

| Area | Result |
| --- | --- |
| Application | Frontend served by Nginx, Express REST API, PostgreSQL. Create, list, complete, and delete tasks with live counts. |
| Containers | One image per tier, wired by Docker Compose on a private network with health checks and a named volume. |
| Infrastructure | Terraform defines the VPC, public subnet, internet gateway, routing, security group, IAM roles, GitHub OIDC trust, and an EC2 instance with an encrypted disk. |
| CI | Every push and pull request runs the backend tests against a real PostgreSQL service and builds both images. |
| CD | Pushes to `main` publish images tagged with the commit SHA to GHCR, assume an AWS role through OIDC, and deploy with SSM Run Command. |
| Verification | The deploy waits for `/health` to report both the API and the database healthy before the job passes. |

## Architecture

### Application tiers

![Application architecture](screenshots/architecture/app-architecture.png)

- **Presentation.** Nginx serves the static frontend on port 80 and proxies `/api/` and `/health` to the backend. The browser never talks to the API port directly.
- **Application.** Express handles validation and CRUD. It reads its database settings from environment variables.
- **Data.** PostgreSQL stores tasks in the named volume `pgdata`. Its port is not published to the host or the internet. The backend reaches it at the hostname `db`, which Docker's internal DNS resolves on the `taskitup` network.

### AWS and delivery

![AWS and CI/CD architecture](screenshots/architecture/cicd-architecture.png)

```mermaid
flowchart LR
  dev[Developer] -->|git push main| gh[GitHubActions]
  gh -->|test and build| ghcr[GHCR]
  gh -->|OIDC token| sts[AWS_STS]
  sts -->|temporary credentials| gh
  gh -->|SSM SendCommand| ssm[SystemsManager]
  ssm --> ec2[EC2_t2_nano]
  ec2 -->|docker compose pull| ghcr
  user[Browser] -->|HTTP 80| ec2
```

Terraform runs from my machine. The pipeline never creates or changes infrastructure; it only updates containers on the instance Terraform created.

## Technology stack

| Layer | Technology | Role in this project |
| --- | --- | --- |
| Frontend | HTML, CSS, vanilla JavaScript, Nginx 1.27 | Static UI and reverse proxy |
| Backend | Node.js 22, Express 4 | REST API, validation, health check |
| Database | PostgreSQL 16 | Persistent task storage |
| Containers | Docker, Docker Compose | One container per tier, private network, named volume |
| Infrastructure | Terraform, AWS provider 6.x | VPC, subnet, routing, security group, IAM, EC2 |
| Compute | AWS EC2 `t2.nano`, Amazon Linux 2023 | Hosts Docker and the three containers |
| Access | AWS Systems Manager | Shell access and deployments without SSH |
| Identity | IAM roles, GitHub OIDC | Short-lived credentials for the instance and the pipeline |
| Registry | GitHub Container Registry | Stores images tagged by commit SHA |
| CI/CD | GitHub Actions | Test, build, publish, deploy |

## Infrastructure as code

All AWS resources live in [`terraform/`](terraform/). Terraform reports 16 resources on the first plan.

| File | Contents |
| --- | --- |
| [`versions.tf`](terraform/versions.tf) | Terraform and AWS provider version constraints |
| [`providers.tf`](terraform/providers.tf) | Region from a variable, default tags on every resource |
| [`variables.tf`](terraform/variables.tf) | Region, instance type, CIDRs, SSH toggle, disk size, GitHub repository |
| [`main.tf`](terraform/main.tf) | VPC, subnet, internet gateway, route table, security group, EC2 role, instance |
| [`github_oidc.tf`](terraform/github_oidc.tf) | GitHub OIDC provider and the deploy role scoped to this repository's `main` branch |
| [`user_data.sh`](terraform/user_data.sh) | First-boot script: swap file, Docker, Compose plugin |
| [`outputs.tf`](terraform/outputs.tf) | Public IP, instance ID, network IDs, deploy role ARN |

Design choices:

- **One public subnet, no NAT gateway.** A single instance with a public IP is enough here. A NAT gateway would cost more than the instance.
- **AMI from SSM Parameter Store.** The instance always launches from the current Amazon Linux 2023 image without a hardcoded AMI ID.
- **Explicit `depends_on`.** The instance waits for the internet route and the SSM policy, because neither is referenced in its arguments.
- **IMDSv2 required.** The instance metadata service only accepts session tokens.
- **State stays local and is not committed.** `terraform.tfstate`, `.terraform/`, and `terraform.tfvars` are in `.gitignore`.

## Containers

| Service | Image | Exposed | Health check |
| --- | --- | --- | --- |
| `frontend` | `nginx:1.27-alpine` plus static files and `nginx.conf` | Host port 80 | HTTP request to `/` |
| `backend` | `node:22-alpine`, production dependencies only, runs as `node` | Internal port 3000 | `GET /health` |
| `db` | `postgres:16-alpine` | Internal port 5432 | `pg_isready` |

- Startup is ordered by health, not by container start: `db` must be healthy before `backend`, and `backend` before `frontend`.
- [`docker-compose.yml`](docker-compose.yml) builds images locally. [`deploy/docker-compose.yml`](deploy/docker-compose.yml) runs prebuilt GHCR images on EC2.
- Nginx resolves `backend` at request time through Docker's DNS, so recreating the backend container does not leave Nginx pointing at a stale address.
- `GET /health` runs `SELECT 1`. It returns `200` when the API and database are both reachable and `503` otherwise.

## CI/CD pipeline

Defined in [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

```mermaid
flowchart LR
  push[Push or PR to main] --> test
  test --> images
  images -->|main push only| deploy
  test["test: npm test against PostgreSQL"]
  images["images: build frontend and backend, push to GHCR on main"]
  deploy["deploy: OIDC, SSM Run Command, wait for health"]
```

| Job | Runs on | What it does |
| --- | --- | --- |
| `test` | Push and pull request | Starts a PostgreSQL service container, installs the backend with `npm ci`, runs the test suite |
| `images` | After `test` | Builds both images. On `main` pushes, publishes them as `ghcr.io/ayberkgerey/task-it-up-<tier>:<commit-sha>` |
| `deploy` | `main` pushes only | Assumes the deploy role through OIDC, sends the compose file and deploy script through SSM, waits for `/health` |

Deployment behavior on the instance ([`deploy/remote-deploy.sh`](deploy/remote-deploy.sh)):

1. Refuses to run if `/opt/task-it-up/.env` is missing.
2. Pulls the exact images for the commit being deployed.
3. Runs `docker compose up -d`. It never runs `docker compose down -v`, so the `pgdata` volume survives every deploy.
4. Polls `http://127.0.0.1/health` up to six times. On failure it prints container status and recent logs, and the GitHub job fails.

Images are immutable per commit. Rolling back means deploying an earlier SHA.

## Security decisions

| Decision | Why |
| --- | --- |
| No SSH. Port 22 is not opened unless `enable_ssh` is set to `true` | Administration goes through Session Manager, which IAM controls and AWS logs |
| Security group allows inbound TCP 80 only | PostgreSQL and the API are unreachable from the internet. Verified with `nc` from outside |
| PostgreSQL port never published | Only containers on the `taskitup` network can reach the database |
| GitHub authenticates to AWS with OIDC | No AWS access key exists in GitHub. Credentials last for one job |
| Deploy role trusts only `ayberkgerey/aws-3tier-taskapp` on `refs/heads/main` | Forks, pull requests, and other branches cannot assume it |
| Deploy role can only run `AWS-RunShellScript` on this one instance | It cannot create, change, or delete infrastructure |
| Instance role has only `AmazonSSMManagedInstanceCore` | The server has no permissions beyond being managed by SSM |
| Database password stays on the instance in `/opt/task-it-up/.env` with mode `600` | It is not in git, Terraform state, GitHub, or the pipeline logs |
| Encrypted `gp3` root volume, IMDSv2 required | Data at rest is encrypted; metadata requests need a session token |
| Backend container runs as the non-root `node` user | Limits what a compromised process can do inside the container |

## Cost decisions

- **`t2.nano`**, the smallest general-purpose instance in `eu-central-1`. The instance type is a Terraform variable, so it can be raised without editing resources.
- **No NAT gateway, no load balancer, no RDS.** Each would cost more per month than the instance, and none is needed for one host.
- **No Elastic IP.** The instance uses the public IPv4 address assigned at launch. AWS bills public IPv4 addresses either way; the address changes if the instance is replaced.
- **Database in a container** on the instance disk instead of a managed database.
- **`terraform destroy`** removes everything when the environment is not in use.

The tradeoff is availability: one instance in one availability zone, with no automatic failover. That is acceptable for this project and is listed under [limitations](#limitations-and-next-steps).

## Evidence

### Terraform plan

The first plan only adds resources: `t2.nano`, `eu-central-1`, and the outputs used later by the pipeline.

![terraform plan output](screenshots/terraform-plan.png)

### Network

The VPC resource map: one public subnet in `eu-central-1a`, its route table, and the internet gateway.

![VPC resource map](screenshots/vpc.png)

### EC2 and security group

Inbound rules allow TCP 80 only. The instance uses the `task-it-up-ec2-role` and requires IMDSv2. Account identifiers are redacted.

![EC2 security tab](screenshots/ec2-sg.png)

### Ports from outside AWS

Port 80 accepts connections. Ports 22 and 5432 time out.

![nc port checks](screenshots/port-connections.png)

### Containers on the instance

Captured through Session Manager, without SSH. Three healthy containers, images pulled from GHCR by commit SHA, PostgreSQL not published, the `pgdata` volume, and memory use on a 512 MB instance with swap enabled.

![docker ps through Session Manager](screenshots/sm-docker.png)

### CI/CD

A `main` push with `test`, `images`, and `deploy` all passing. The deploy job authenticates through OIDC and deploys through Systems Manager.

![GitHub Actions run](screenshots/github-actions.png)

### Running application

The health endpoint confirms the API and database. The runtime panel shows which instance served the page.

![health endpoint](screenshots/healthcheck.png)

![AWS runtime panel](screenshots/web-aws-runtime.png)

## Problems I hit and how I solved them

**Docker was never installed on the instance.**
The deploy failed with `docker: command not found`. The cloud-init log showed `dnf install` ended with `Killed`. A `t2.nano` has about 454 MB of usable memory, and the kernel stopped `dnf` while it processed the package metadata. I added a 1 GB swap file before the install in [`user_data.sh`](terraform/user_data.sh) and turned off weak dependencies. Lesson: read the boot logs, and size the setup steps for the instance type, not only the application.

**The pipeline could not see its AWS settings.**
The deploy step printed empty values for the role ARN and instance ID. The workflow reads `vars.*`, which are GitHub Actions *variables*. Values stored as *secrets* are not visible through `vars`. Lesson: decide what is secret and what is configuration. A role ARN and an instance ID are configuration.

**The first deploy stopped before touching containers.**
The script found no `.env` on the instance and exited. That was intended: the database password should never travel through the pipeline. I created the file once through Session Manager with a generated password and `chmod 600`. Lesson: decide where each secret lives before building the pipeline around it.

**GitHub OIDC subject claims changed.**
Repositories created on or after 15 July 2026 can send a subject that includes numeric owner and repository IDs, so a trust policy that only matches `repo:owner/name:ref:refs/heads/main` can reject them. The deploy role accepts both the name-only form and the ID form, still limited to `main`. Lesson: the trust policy is the security boundary, so it is worth reading the provider's current documentation for it.

**Changing the boot script would replace the server.**
`user_data_replace_on_change` is enabled, so editing `user_data.sh` makes the next `terraform apply` create a new instance with a new IP and an empty disk. I fixed the running instance through SSM and kept the corrected script for future instances. Lesson: read `terraform plan` for `must be replaced` before applying.

## What I learned

**Infrastructure as code**
- Terraform builds a dependency graph from resource references. `depends_on` covers dependencies the arguments do not show.
- State maps configuration to real resources and has to be protected like a credential.
- Variables, outputs, and validation rules make a configuration reusable and safer to change.

**AWS networking and security**
- A subnet is public because its route table sends `0.0.0.0/0` to an internet gateway, not because of its name.
- Security groups are stateful allow-lists. Leaving a port out is what keeps it closed.
- Instance roles, OIDC federation, and trust policies replace stored credentials.
- Session Manager gives audited shell access without a public port or key pair.

**Containers**
- Service names act as DNS names on a user-defined Docker network.
- Health checks with `depends_on: condition: service_healthy` control startup order.
- Named volumes separate data lifetime from container lifetime. `down -v` deletes them.

**CI/CD**
- Splitting test, build, and deploy into jobs makes failures easy to locate.
- Tagging images with the commit SHA gives traceable deployments and simple rollbacks.
- A deploy is finished when the health check passes, not when the command returns.

**Operations**
- Small instances fail in ways that local machines hide. Memory limits showed up during package installation, before the application ran.
- Logs answered every problem in this project: cloud-init logs, SSM command output, and GitHub Actions step logs.

## Repository structure

```text
.
├── .github/workflows/deploy.yml   CI/CD pipeline
├── backend/                       Express API, tests, Dockerfile
├── frontend/                      Static UI, nginx.conf, Dockerfile
├── deploy/
│   ├── docker-compose.yml         Compose file used on EC2 with GHCR images
│   ├── remote-deploy.sh           Pull, start, and health-check script run by SSM
│   └── env.example                Template for /opt/task-it-up/.env on the instance
├── terraform/                     AWS infrastructure
├── docker-compose.yml             Local three-container setup
├── .env.example                   Local environment template
└── screenshots/                   Architecture diagrams and evidence
```

## Running it

### Locally with Docker

```bash
cp .env.example .env              # set POSTGRES_PASSWORD
docker compose up --build
```

Open http://localhost. Health check: http://localhost/health.

### Backend tests

```bash
cd backend
npm ci
npm test
```

The API tests need a reachable PostgreSQL. Without one they are skipped, and the validation tests still run.

### Deploying to AWS

1. In `terraform/`, copy `terraform.tfvars.example` to `terraform.tfvars` and set `github_repository`.
2. Run `terraform init`, `terraform plan`, and `terraform apply`.
3. In the GitHub repository, add Actions **variables** `AWS_ROLE_ARN`, `EC2_INSTANCE_ID`, and `AWS_REGION` from the Terraform outputs.
4. Through Session Manager, create `/opt/task-it-up/.env` on the instance from [`deploy/env.example`](deploy/env.example).
5. Push to `main`.

`terraform destroy` removes every resource, including the instance disk and the database on it.

## Limitations and next steps

These are known gaps, listed with what I would do about them:

- **HTTP only.** Add a domain, an Application Load Balancer or Caddy, and TLS.
- **Single instance in one availability zone.** Move to an Auto Scaling group across two zones, or to ECS.
- **Database lives on the instance disk.** Move to Amazon RDS with automated backups, or at least add EBS snapshots.
- **`.env` is created by hand.** Store the password in SSM Parameter Store as a `SecureString` and write `.env` at boot.
- **Deploys target an instance ID.** Target the instance by tag so a replaced instance needs no GitHub change.
- **Terraform state is local.** Move it to an S3 backend with locking.
- **No monitoring or alerts.** Ship container logs to CloudWatch and alarm on the health check.

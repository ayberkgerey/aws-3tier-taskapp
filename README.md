# Task It Up

Phase 1 is a task list split into a static frontend, an Express API, and PostgreSQL on your machine. Docker, Terraform, and GitHub Actions are not part of this phase.

## Run it locally

Requirements: Node.js 20+ and PostgreSQL.

```bash
createdb taskitup
cp .env.example .env
```

Edit `.env` with your PostgreSQL user and password. A local server that trusts connections from your OS user can use an empty `PGPASSWORD`.

```bash
cd backend
npm install
npm test
npm run dev
```

In a second terminal, serve the frontend on the origin allowed by `FRONTEND_ORIGIN`:

```bash
npx serve frontend -l 8080
```

Open http://localhost:8080. The page calls the API at http://localhost:3000.

## API

- `GET /health` — API and database check, plus the EC2 fields below
- `GET /api/tasks` — tasks plus `total`, `completed`, and `pending` counts
- `POST /api/tasks` — `{ "title": "..." }`
- `PATCH /api/tasks/:id` — `{ "completed": true }`
- `DELETE /api/tasks/:id`

The API creates the `tasks` table on startup if it does not exist. `.env` is not committed.

`GET /health` returns 200 when the API can run `SELECT 1` on PostgreSQL. It returns 503 when that check fails. Use this path for a later container or instance health check. The response does not include database credentials.

## AWS values

The app is still running on your machine. These fields stay empty until you create the EC2 instance and copy the real values into its environment. The page reads them from `GET /health`.

| Variable | What to copy |
| --- | --- |
| `AWS_REGION` | Region, default `eu-central-1` |
| `EC2_INSTANCE_ID` | Instance ID, for example `i-0123456789abcdef0` |
| `EC2_INSTANCE_TYPE` | Instance type, for example `t3.micro` |
| `EC2_AVAILABILITY_ZONE` | Availability zone, for example `eu-central-1a` |
| `EC2_PUBLIC_IP` | Public IPv4 address |
| `EC2_PRIVATE_IP` | Private IPv4 address |
| `APP_URL` | Application URL, for example `http://<public-ip>` |
| `VPC_ID` | VPC ID |
| `SUBNET_ID` | Public subnet ID |
| `SECURITY_GROUP_ID` | Security group ID |

Health check URL after the app is on EC2: `http://<public-ip>/health`. Locally it is http://localhost:3000/health.

## Terraform

The files in `terraform/` describe one VPC, one public subnet, an internet gateway, a security group, an SSM instance role, and one EC2 instance in `eu-central-1`. The instance user data installs Docker and the Compose plugin. It does not start the application. Port 80 stays empty until the first deploy.

Changing `user_data.sh` replaces the instance on the next apply because `user_data_replace_on_change` is true. That deletes the root disk. Do that only before the database has data you need.

State stays on your machine in `terraform.tfstate`. That file is gitignored. Copy the example variables, then run the commands yourself:

```bash
cd terraform
cp terraform.tfvars.example terraform.tfvars
terraform init
terraform plan
terraform apply
```

`terraform plan` should show adds only, region `eu-central-1`, instance type `t3.micro`, encrypted `gp3` root volume, ingress on port 80, and no port 22 or 5432. After apply, `terraform output` prints the values for the AWS runtime panel. `http://<public-ip>` will not serve the app yet.

`terraform destroy` deletes the instance and its disk. Run it yourself when you want to stop the EC2 and EBS charges. Do not run it while you still need the machine.

Set `github_repository` to `owner/name` in `terraform.tfvars` before the deploy role can exist. After apply, `terraform output github_deploy_role_arn` is the value for GitHub.

## Docker

Compose runs the three tiers on one network named `taskitup`. Nginx publishes port 80 and proxies `/api` and `/health` to the `backend` container. The API reaches PostgreSQL at the hostname `db`. The database port is not published. The volume `pgdata` keeps the tasks.

Add `POSTGRES_PASSWORD` to `.env`, then:

```bash
docker compose up --build
```

Open http://localhost. The static server on port 8080 still calls http://localhost:3000. Behind Nginx the page calls relative `/api`.

Do not run `docker compose down -v`. The `-v` flag deletes `pgdata`.

## GitHub Actions

`.github/workflows/deploy.yml` runs on pull requests and pushes to `main`.

- Every run installs the backend and executes `npm test` against a PostgreSQL service.
- Every run builds the frontend and backend images.
- A push to `main` also pushes those images to GHCR, tagged with the commit SHA, then tells the EC2 instance to pull them.

The workflow does not create repository variables. After the first successful image push, create these yourself:

- Variable `AWS_ROLE_ARN`: Terraform output `github_deploy_role_arn`.
- Variable `EC2_INSTANCE_ID`: Terraform output `ec2_instance_id`.
- Variable `AWS_REGION`: `eu-central-1`.

On the instance, through Session Manager, create `/opt/task-it-up/.env` from `deploy/env.example`. The pipeline updates containers and does not print or replace that file. If the GHCR packages are private, also place `ghcr-user` and `ghcr-token` in that directory. A token with `read:packages` is enough. The token is not stored in GitHub Actions logs.

Repositories created on or after 15 July 2026 put numeric IDs in the OIDC subject. The deploy role accepts both `repo:owner/name:ref:refs/heads/main` and `repo:owner@ORG_ID/name@REPO_ID:ref:refs/heads/main`. Only `main` can assume it. There is no long-lived AWS access key.

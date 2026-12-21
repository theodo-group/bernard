# One workspace per ticket in flight: a container with the project's working copy, and a Postgres of its own.
terraform {
  required_providers {
    coder = {
      source = "coder/coder"
    }
    docker = {
      source = "kreuzwerker/docker"
    }
    random = {
      source = "hashicorp/random"
    }
  }
}

variable "coder_network" {
  type        = string
  description = "The Docker network the workspaces share with the Coder server, bernard for the local Coder. Empty for none."
  default     = ""
}

variable "docker_socket" {
  type        = string
  description = "The Docker daemon the workspaces run on."
  default     = "unix:///var/run/docker.sock"
}

variable "git_dir" {
  type        = string
  description = "Host directory holding the bare repositories the workspaces clone and push to."
}

variable "image" {
  type        = string
  description = "The workspace image, built locally by demo/scripts/up.sh."
  default     = "bernard-demo-workspace:latest"
}

provider "docker" {
  host = var.docker_socket
}

data "coder_provisioner" "me" {}
data "coder_workspace" "me" {}
data "coder_workspace_owner" "me" {}

data "coder_parameter" "repo" {
  name         = "repo"
  display_name = "Repository"
  description  = "Bare repository under the git directory, without .git."
  type         = "string"
  default      = "demo"
  mutable      = false
  validation {
    regex = "^[A-Za-z0-9_.-]+$"
    error = "The repository must hold only letters, digits, '.', '_' and '-'."
  }
}

data "coder_parameter" "branch" {
  name         = "branch"
  display_name = "Branch"
  description  = "The branch the working copy is on. Created from the base branch when the remote has none."
  type         = "string"
  mutable      = false
  validation {
    regex = "^([A-Za-z0-9][A-Za-z0-9._/-]*)?$"
    error = "The branch must hold only letters, digits, '.', '_', '/' and '-'."
  }
}

data "coder_parameter" "base" {
  name         = "base"
  display_name = "Base branch"
  type         = "string"
  default      = "main"
  mutable      = false
  validation {
    regex = "^([A-Za-z0-9][A-Za-z0-9._/-]*)?$"
    error = "The base branch must hold only letters, digits, '.', '_', '/' and '-'."
  }
}

data "coder_parameter" "with_db" {
  name         = "with_db"
  display_name = "Database"
  description  = "A Postgres of its own, for the ticket steps that run the tests. Upstream steps go without."
  type         = "bool"
  default      = "true"
  mutable      = false
}

locals {
  name    = "factory-demo-${data.coder_workspace.me.id}"
  with_db = tobool(data.coder_parameter.with_db.value)
  running = data.coder_workspace.me.start_count
}

resource "random_password" "db" {
  length  = 32
  special = false
}

locals {
  db_password = random_password.db.result
}

resource "coder_agent" "main" {
  arch = data.coder_provisioner.me.arch
  os   = "linux"
  dir  = "/home/node/work"
  env = {
    REPO         = data.coder_parameter.repo.value
    BRANCH       = data.coder_parameter.branch.value
    BASE         = data.coder_parameter.base.value
    DATABASE_URL = local.with_db ? "postgres://app:${local.db_password}@db:5432/app" : ""
  }
}

resource "coder_script" "checkout" {
  agent_id           = coder_agent.main.id
  display_name       = "Checkout"
  run_on_start       = true
  start_blocks_login = true
  script             = <<-EOT
    set -eu
    work=/home/node/work
    if [ ! -d "$work/.git" ]; then
      git clone --quiet "file:///srv/git/$REPO.git" "$work"
      cd "$work"
      if git rev-parse --verify --quiet "origin/$BRANCH" >/dev/null; then
        git checkout --quiet "$BRANCH"
      else
        git checkout --quiet --no-track -b "$BRANCH" "origin/$BASE"
      fi
    fi
    cd "$work"
    if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile --reporter=silent; fi
    if [ -n "$${DATABASE_URL:-}" ]; then
      for _ in $(seq 1 60); do pg_isready -q -h db -U app && break; sleep 1; done
      pg_isready -h db -U app
    fi
  EOT
}

resource "docker_network" "workspace" {
  name = local.name
}

resource "docker_volume" "home" {
  name = "${local.name}-home"
  lifecycle {
    ignore_changes = all
  }
}

resource "docker_container" "db" {
  count = local.running * (local.with_db ? 1 : 0)
  image = "postgres:17-alpine"
  name  = "${local.name}-db"
  env   = ["POSTGRES_USER=app", "POSTGRES_PASSWORD=${local.db_password}", "POSTGRES_DB=app"]
  tmpfs = { "/var/lib/postgresql/data" = "rw" }
  networks_advanced {
    name    = docker_network.workspace.name
    aliases = ["db"]
  }
}

resource "docker_container" "workspace" {
  count      = local.running
  image      = var.image
  name       = local.name
  hostname   = data.coder_workspace.me.name
  entrypoint = ["sh", "-c", coder_agent.main.init_script]
  env        = ["CODER_AGENT_TOKEN=${coder_agent.main.token}"]
  networks_advanced {
    name = docker_network.workspace.name
  }
  dynamic "networks_advanced" {
    for_each = var.coder_network != "" ? [var.coder_network] : []
    content {
      name = networks_advanced.value
    }
  }
  volumes {
    container_path = "/home/node"
    volume_name    = docker_volume.home.name
  }
  volumes {
    container_path = "/srv/git"
    host_path      = var.git_dir
  }
  labels {
    label = "coder.workspace"
    value = data.coder_workspace.me.name
  }
}

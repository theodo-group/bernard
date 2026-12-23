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
  description = "The Docker daemon the workspaces run on. Empty for the provisioner's default, DOCKER_HOST or the local socket."
  default     = ""
}

variable "github_token" {
  type        = string
  description = "The token the workspaces clone and push with. Empty for a public repository."
  default     = ""
  sensitive   = true
}

provider "docker" {
  host = var.docker_socket != "" ? var.docker_socket : null
}

data "coder_provisioner" "me" {}
data "coder_workspace" "me" {}
data "coder_workspace_owner" "me" {}

data "coder_parameter" "repo" {
  name         = "repo"
  display_name = "Repository"
  description  = "The GitHub repository, as owner/name."
  type         = "string"
  mutable      = false
  validation {
    regex = "^([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?$"
    error = "The repository must be owner/name."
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
  default      = "false"
  mutable      = false
}

locals {
  name    = "bernard-${data.coder_workspace.me.id}"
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
    # The bernard the project installs in .factory/ comes first: the command steps of the merge and ready-for-review segments run `bernard merge` and `bernard ready-for-review`.
    # Warning: ~/.local/bin comes last. It is on the volume that outlives the image, and would hide the image's tools.
    PATH     = "/home/node/work/.factory/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin:/home/node/.local/bin"
    GH_TOKEN = var.github_token
    # Warning: the orchestrator that runs in a feature's workspace creates and drives the tickets' workspaces, so the
    # workspace holds its owner's Coder session, which every process in it, the steps' agents among them, can use.
    CODER_URL           = data.coder_workspace.me.access_url
    CODER_SESSION_TOKEN = data.coder_workspace_owner.me.session_token
    REPO                = data.coder_parameter.repo.value
    BRANCH              = data.coder_parameter.branch.value
    BASE                = data.coder_parameter.base.value
    DATABASE_URL        = local.with_db ? "postgres://app:${local.db_password}@db:5432/app" : ""
  }
}

resource "coder_script" "checkout" {
  agent_id           = coder_agent.main.id
  display_name       = "Checkout"
  run_on_start       = true
  start_blocks_login = true
  script             = <<-EOT
    set -eu
    mkdir -p "$HOME/.local/bin"
    command -v pnpm >/dev/null || corepack enable --install-directory "$HOME/.local/bin" pnpm
    if ! command -v coder >/dev/null; then
      curl -fsSL -o /tmp/coder "$CODER_URL/bin/coder-linux-$(dpkg --print-architecture)"
      chmod +x /tmp/coder
      mv /tmp/coder "$HOME/.local/bin/coder"
    fi
    git config --global user.name >/dev/null || git config --global user.name "Bernard the taktician"
    git config --global user.email >/dev/null || git config --global user.email "factory@example.com"
    git config --global credential.https://github.com.helper '!f() { [ -n "$GH_TOKEN" ] || exit 0; echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'
    # Warning: without prompts, a clone with no usable token fails instead of waiting on Coder's browser login.
    export GIT_TERMINAL_PROMPT=0
    unset GIT_ASKPASS SSH_ASKPASS
    work="$HOME/work"
    # Warning: a clone stopped midway leaves a repository with no commit, which only a fresh clone recovers.
    if [ -d "$work/.git" ] && ! git -C "$work" rev-parse --verify --quiet HEAD >/dev/null; then
      rm -rf "$work"
    fi
    if [ ! -d "$work/.git" ]; then
      git clone --quiet "https://github.com/$REPO.git" "$work"
      cd "$work"
      if git rev-parse --verify --quiet "origin/$BRANCH" >/dev/null; then
        git checkout --quiet "$BRANCH"
      else
        git checkout --quiet --no-track -b "$BRANCH" "origin/$BASE"
      fi
    fi
    cd "$work"
    if [ -f pnpm-lock.yaml ]; then pnpm install --frozen-lockfile --reporter=silent; fi
    if [ -f .factory/pnpm-lock.yaml ]; then pnpm --dir .factory --ignore-workspace install --frozen-lockfile --reporter=silent; fi
    if [ -n "$${DATABASE_URL:-}" ]; then
      for _ in $(seq 1 60); do (echo > /dev/tcp/db/5432) 2>/dev/null && break; sleep 1; done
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

resource "docker_image" "base" {
  name         = "bernard-workspace-base:${substr(filesha1("${path.module}/Dockerfile"), 0, 12)}"
  keep_locally = true
  build {
    context = path.module
  }
}

resource "docker_image" "workspace" {
  name         = "bernard-workspace:${substr(sha1("${filesha1("${path.module}/Dockerfile")}${filesha1("${path.module}/tools.Dockerfile")}"), 0, 12)}"
  keep_locally = true
  build {
    context    = path.module
    dockerfile = "tools.Dockerfile"
    build_args = { BASE = docker_image.base.name }
  }
}

resource "docker_container" "workspace" {
  count      = local.running
  image      = docker_image.workspace.image_id
  name       = local.name
  hostname   = data.coder_workspace.me.name
  user       = "node"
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
  labels {
    label = "coder.workspace"
    value = data.coder_workspace.me.name
  }
}

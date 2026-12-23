.DEFAULT_GOAL := help
COMPOSE := docker compose -f docker/compose/development.yaml -f docker/compose/development.distributed.yaml
SCOPE ?= all
MODE ?= default
PNPM := pnpm

.PHONY: help setup build up dev down restart logs ps health shell upgrade seed db-shell graphql-types dependencies-update dependencies-audit ci lint lint-fix linter linter-fix test test-backend test-frontend test-e2e test-watch test-ci test-chart test-install e2e-report docs-check

help: ## Show supported commands
	@awk 'BEGIN {FS = ":.*?## "} /^[a-zA-Z_-]+:.*?## / {printf "%-24s %s\n", $$1, $$2}' $(MAKEFILE_LIST)

setup: test-install build ## Prepare local development (requires DHI builder login)
	$(COMPOSE) up -d --wait --wait-timeout 240
	$(MAKE) seed

build: ## Build the development runtime and upgrade images
	$(COMPOSE) build backend-http backend-realtime backend-worker backend-coordination backend-fleet-control upgrade frontend-web

up: ## Start the local development services
	$(COMPOSE) up -d --wait --wait-timeout 240

dev: ## Develop with native Compose watch and Vite hot reload
	$(COMPOSE) up --watch

down: ## Stop local services while preserving data
	$(COMPOSE) down

restart: ## Restart local services
	$(COMPOSE) restart

logs: ## Follow service logs (optional SERVICE)
	$(COMPOSE) logs --follow $(SERVICE)

ps: ## Show local services
	$(COMPOSE) ps

health: ## Check current backend readiness
	$(COMPOSE) exec -T backend-http node -e "fetch('http://127.0.0.1:3000/ready').then(r=>process.exit(r.ok?0:1))"

shell: ## Open the development tooling container (production images have no shell)
	$(COMPOSE) exec backend-http sh

upgrade: ## Apply the current release schema and data upgrade to the development installation
	$(COMPOSE) run --rm upgrade

seed: ## Load public development fixtures into the development database
	$(COMPOSE) exec -T -e PLEEY_ALLOW_DEVELOPMENT_SEED=true backend-http pnpm --filter @pleey/upgrade seed

db-shell: ## Open the development database shell
	$(COMPOSE) exec postgres psql -U pleeyapp -d pleeydb

graphql-types: ## Regenerate GraphQL client contracts
	$(PNPM) --filter @pleey/frontend-web graphql:codegen

dependencies-update: ## Select workspace dependency updates
	$(PNPM) update --recursive --interactive --latest

dependencies-audit: ## Report workspace dependency vulnerabilities
	$(PNPM) audit

ci: ## Run the workspace's required static, build and test checks
	$(PNPM) install --frozen-lockfile
	$(PNPM) build
	$(PNPM) lint:ci
	$(PNPM) test:ci
	$(PNPM) docs:check

lint: ## Run architecture, application and repository linters
	$(PNPM) lint:ci
	$(MAKE) linter

lint-fix: ## Apply safe application formatting fixes
	$(PNPM) -r --if-present lint:fix

linter: ## Run the existing shared repository linter
	$(call run_linter,)

linter-fix: ## Apply shared formatting fixes
	$(call run_linter,-e FIX_MARKDOWN_PRETTIER=true -e FIX_YAML_PRETTIER=true -e FIX_SHELL_SHFMT=true)

test: ## Run selected tests (SCOPE=all|backend|frontend|e2e, MODE=default|watch|ci|smoke|ui)
	./scripts/test-runner.sh $(SCOPE) $(MODE)

test-backend: ## Run backend unit tests
	./scripts/test-runner.sh backend $(MODE)

test-frontend: ## Run frontend unit tests
	./scripts/test-runner.sh frontend $(MODE)

test-e2e: ## Run browser journeys on a fresh isolated production installation
	./scripts/test-runner.sh e2e $(MODE)

test-watch: ## Watch unit tests (SCOPE=backend|frontend)
	./scripts/test-runner.sh $(SCOPE) watch

test-ci: ## Run unit tests with CI reporting
	$(PNPM) test:ci

test-chart: ## Qualify the prepared chart on isolated Kubernetes with enforcing CNI
	./scripts/test-chart.sh "$(CHART_ARCHIVE)" "$(CHART_SHA256)"

test-install: ## Reproduce the workspace dependency graph
	$(PNPM) install --frozen-lockfile

e2e-report: ## Open the latest browser report
	$(PNPM) --filter @pleey/e2e report

docs-check: ## Check generated reference and guide freshness
	$(PNPM) docs:check

define run_linter
	set -eu; \
	DEFAULT_WORKSPACE="$(CURDIR)"; \
	LINTER_IMAGE="pleey-linter:local"; \
	VOLUME="$$DEFAULT_WORKSPACE:$$DEFAULT_WORKSPACE"; \
	DEFAULT_BRANCH="$$(git -C "$$DEFAULT_WORKSPACE" rev-parse --abbrev-ref HEAD 2>/dev/null)"; \
	PLEEY_GIT_COMMON_DIR="$$(git rev-parse --path-format=absolute --git-common-dir)"; \
	docker build --platform=linux/amd64 --build-arg UID=$(shell id -u) --build-arg GID=$(shell id -g) --tag $$LINTER_IMAGE .; \
	docker run \
		--platform=linux/amd64 \
		-v $$VOLUME \
		-v "$$PLEEY_GIT_COMMON_DIR:$$PLEEY_GIT_COMMON_DIR:ro" \
		--rm \
		-e DEFAULT_WORKSPACE="$$DEFAULT_WORKSPACE" \
		-e DEFAULT_BRANCH="$$DEFAULT_BRANCH" \
		-e USE_FIND_ALGORITHM=false \
		-e FILTER_REGEX_INCLUDE="$(filter-out $@,$(MAKECMDGOALS))" \
		-e VALIDATE_BIOME_FORMAT=false \
		-e VALIDATE_BIOME_LINT=false \
		-e 'KUBERNETES_KUBECONFORM_OPTIONS=-ignore-missing-schemas -ignore-filename-pattern .*Chart\.yaml -ignore-filename-pattern .*values.*\.yaml -ignore-filename-pattern .*values\.schema\.json -ignore-filename-pattern charts/.*/templates/.* -ignore-filename-pattern charts/.*/crds/.*' \
		$(1) \
		$$LINTER_IMAGE
endef

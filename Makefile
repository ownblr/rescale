.PHONY: build up stop clean logs seed test backend-test frontend-test \
	frontend-typecheck e2e-typecheck e2e-ui e2e-report frontend-build check-all check-env

check-env:
	$(if $(wildcard .env),,$(error .env file not found. Run: cp .env.example .env — then review the values before continuing))

build: check-env
	docker compose build

up: check-env
	docker compose up -d

stop:
	docker compose down

clean:
	docker compose down -v --remove-orphans

logs:
	docker compose logs -f

seed:
	docker compose exec backend python manage.py seed_jobs --count 200

test:
	-docker compose -f docker-compose.test.yml down -v --remove-orphans
	docker compose -f docker-compose.test.yml up -d --build --wait
	docker compose -f docker-compose.test.yml run --rm playwright
	docker compose -f docker-compose.test.yml down -v --remove-orphans

# Development Testing Commands
# -----------------------------

backend-test:
	cd backend && python -m pytest

frontend-typecheck:
	cd frontend && npm run typecheck

frontend-test:
	cd frontend && npm test

e2e-typecheck:
	cd e2e && npm run typecheck

frontend-build:
	cd frontend && npm run build

check-all: backend-test frontend-typecheck frontend-test \
	e2e-typecheck frontend-build
	@echo ""
	@echo "All local checks passed"

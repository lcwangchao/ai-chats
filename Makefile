SHELL := /bin/bash

PORT ?= 8000
HOST ?= 127.0.0.1

PYTHON := ../.venv/bin/python
UI_DIR := ui

.PHONY: run ui-build ui-install

ui-install:
	cd $(UI_DIR) && npm install

ui-build: ui-install
	cd $(UI_DIR) && npm run build

run: ui-build
	$(PYTHON) -m uvicorn aichats.oneproc:app --app-dir . --host $(HOST) --port $(PORT)


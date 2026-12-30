SHELL := /bin/bash
.DEFAULT_GOAL := help

HOST ?= localhost
PORT ?= 5173
PREVIEW_PORT ?= 4173
NPM_FLAGS ?=

.PHONY: help install ci dev dev-lan preview build typecheck lint test test-watch sw-check check clean clean-all

help: ## 显示可用命令列表
	@echo "S7棘轮 Stock Board · 本地开发常用命令"
	@echo ""
	@awk 'BEGIN {FS = ":.*## "} /^[a-zA-Z0-9_-]+:.*## / {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}' $(MAKEFILE_LIST)
	@echo ""
	@echo "可选变量覆盖示例："
	@echo "  make dev PORT=3000                 指定开发端口"
	@echo "  make dev-lan PORT=5173             局域网暴露（手机扫码/PWA 调试）"
	@echo "  make ci NPM_FLAGS=--registry=https://registry.npmjs.org"

install: ## 安装依赖（npm install）
	npm install $(NPM_FLAGS)

ci: ## 按 lockfile 严格安装依赖（与 CI 一致）
	npm ci $(NPM_FLAGS)

dev: ## 启动本地 Vite 开发服务器（默认 http://localhost:5173）
	npx vite --host $(HOST) --port $(PORT)

dev-lan: ## 局域网启动开发服务器（0.0.0.0，方便手机联调 PWA）
	npx vite --host 0.0.0.0 --port $(PORT)

build: ## 执行 TypeScript 校验并构建生产产物（dist/）
	npm run build

preview: build ## 构建并本地预览生产包（含 Service Worker 与懒加载分包）
	npx vite preview --host $(HOST) --port $(PREVIEW_PORT)

typecheck: ## 仅执行 TypeScript 类型检查（tsc -b）
	npx tsc -b

lint: ## 执行 oxlint 代码静态检查
	npm run lint

test: ## 运行一次全量 Vitest 单元测试
	npm test

test-watch: ## 启动 Vitest 监听模式（改代码自动重跑测试）
	npx vitest

sw-check: ## 校验 public/sw.js 语法
	node --check public/sw.js

check: sw-check test lint build ## 提交前一键全量校验（SW 语法 + 单测 + Lint + 生产构建）

clean: ## 清理构建产物与 TS 增量缓存
	rm -rf dist node_modules/.tmp

clean-all: clean ## 彻底清理 dist 与 node_modules
	rm -rf node_modules

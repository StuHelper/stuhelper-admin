.PHONY: setup check browser storage-browser build dev preview

setup:
	LEFTHOOK=0 pnpm install --frozen-lockfile

check:
	pnpm exec stuhelper-check repository
	pnpm exec stuhelper-check standards --gates=fe-query,sdk-domains
	pnpm run check:docs
	pnpm run check
	pnpm exec stuhelper-check workflows

browser:
	pnpm exec playwright test --config playwright.config.mjs $(if $(MODULE),tests/e2e/$(MODULE).spec.mjs,$(SPEC)) $(ARGS)

storage-browser:
	$(MAKE) browser

build:
	pnpm run build

dev:
	pnpm run dev

preview:
	pnpm exec vite preview --port $${STUHELPER_PREVIEW_PORT:-5174}

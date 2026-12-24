- Patch vulnerable dependencies: Vite 6.4.6 (the production server; fixes a
  critical dev-server advisory), ws 8.23, vue-i18n 11.6 and DOMPurify 3.5.2.
  CI now fails on a critical `npm audit` advisory, and Dependabot proposes one
  grouped minor/patch update a month (Im-6, #6).

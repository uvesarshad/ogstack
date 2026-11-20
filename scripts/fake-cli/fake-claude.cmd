@echo off
rem Windows shim for the fake CLI: runs the Node script next to this file, so the cmd.exe route is exercised.
node "%~dp0fake-claude.mjs" %*

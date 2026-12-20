@echo off
title Home Inventory
rem Home Inventory lives in the Personal suite (port 8780): open its page, then start the suite.
if /i not "%~1"=="/noopen" start "" http://localhost:8780/home-inventory/
call "%~dp0..\..\personal\tray\Start Personal.cmd" /noopen

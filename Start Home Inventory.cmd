@echo off
title Home Inventory
rem Home Inventory lives in the Personal suite (port 8780): start the suite; it opens the page once it answers.
set "PAGE=home-inventory"
if /i "%~1"=="/noopen" set "PAGE=/noopen"
call "%~dp0..\..\personal\tray\Start Personal.cmd" %PAGE%

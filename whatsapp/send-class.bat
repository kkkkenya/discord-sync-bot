@echo off
cd /d "%~dp0"
rem the class group's name lives in data\class-group.txt (git-ignored, not in the public repo)
if not exist data\class-group.txt (echo Put the class group's name in whatsapp\data\class-group.txt first.& pause & exit /b)
set /p GROUP=<data\class-group.txt
echo Step 1: preview
node src\send.js --to "%GROUP%" --file data/class-message.txt
echo.
set /p ok=Step 2: type Y and press Enter to send it to the group (anything else cancels): 
if /i not "%ok%"=="Y" (echo Cancelled, nothing sent.& pause & exit /b)
node src\send.js --to "%GROUP%" --file data/class-message.txt --yes
pause

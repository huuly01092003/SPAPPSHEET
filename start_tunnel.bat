@echo off
echo Dang khoi dong Cloudflare Tunnel...
echo Vui long cho duong dan Public URL hien thi ben duoi (dang .trycloudflare.com)
cloudflared.exe tunnel --url http://localhost:5000
pause

# TradeTier: установка и обновление (Windows)
#   irm https://raw.githubusercontent.com/VardgesM/TradeTier/main/install.ps1 | iex
# Скачивает последний релиз в постоянную папку. Повторный запуск обновляет файлы на месте,
# поэтому закладки в браузере сохраняются. Права администратора не нужны.
& {
  $ErrorActionPreference = 'Stop'
  $ProgressPreference = 'SilentlyContinue'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $dir = Join-Path $env:LOCALAPPDATA 'TradeTier'
  $tmp = Join-Path ([IO.Path]::GetTempPath()) ("tradetier-" + [guid]::NewGuid())
  $update = Test-Path (Join-Path $dir 'manifest.json')
  try {
    New-Item -ItemType Directory -Path $tmp | Out-Null
    Write-Host 'Скачиваю TradeTier...'
    Invoke-WebRequest 'https://github.com/VardgesM/TradeTier/releases/latest/download/tradetier.zip' -OutFile "$tmp\t.zip" -UseBasicParsing
    Expand-Archive "$tmp\t.zip" "$tmp\new"
    $version = (Get-Content "$tmp\new\manifest.json" -Raw -Encoding UTF8 | ConvertFrom-Json).version
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
    foreach ($part in 'src', 'assets', 'icons', '_locales') {
      if (Test-Path "$dir\$part") { Remove-Item "$dir\$part" -Recurse -Force }
    }
    Copy-Item "$tmp\new\*" $dir -Recurse -Force
  } finally {
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  }
  Write-Host ''
  if ($update) {
    Write-Host "Готово: TradeTier обновлён до версии $version" -ForegroundColor Green
    Write-Host 'Откройте chrome://extensions, нажмите значок обновления на карточке TradeTier'
    Write-Host 'и перезагрузите вкладку трейда.'
  } else {
    try { Set-Clipboard $dir; $copied = ' (путь уже скопирован)' } catch { $copied = '' }
    Write-Host "Готово: TradeTier $version скачан в $dir" -ForegroundColor Green
    Write-Host 'Осталось один раз подключить его в браузере:'
    Write-Host '  1. Откройте chrome://extensions (в Edge: edge://extensions)'
    Write-Host '  2. Включите «Режим разработчика»'
    Write-Host '  3. Нажмите «Загрузить распакованное расширение»'
    Write-Host "  4. Вставьте путь в поле «Папка»$copied и подтвердите"
  }
}

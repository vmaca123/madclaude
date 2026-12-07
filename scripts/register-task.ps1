# 작업 스케줄러에 jbu-hub-sync를 등록한다. 매시간 17분에 창 없이 `python -m hub sync`를 돌린다.
# 다시 실행하면 같은 이름의 작업을 덮어쓴다. 관리자 권한은 필요 없다.
#   powershell -ExecutionPolicy Bypass -File scripts\register-task.ps1
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
# python.exe는 콘솔 창을 띄우고, pythonw.exe는 띄우지 않는다. 출력은 logs\sync.log로 간다.
$pythonw = Join-Path (Split-Path -Parent (Get-Command python).Source) "pythonw.exe"
if (-not (Test-Path $pythonw)) { throw "pythonw.exe가 없음: $pythonw" }

$action = New-ScheduledTaskAction -Execute $pythonw -Argument "-m hub sync" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date -Hour 0 -Minute 17 -Second 0) `
    -RepetitionInterval (New-TimeSpan -Hours 1)
# 꺼져 있거나 잠자던 동안 놓친 실행은 켜진 뒤 한 번만 돌린다.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName "jbu-hub-sync" -Action $action -Trigger $trigger -Settings $settings `
    -Description "개인 허브: 학사일정·공지·LMS 수집 ($root)" -Force | Out-Null
Get-ScheduledTask -TaskName "jbu-hub-sync" | Select-Object TaskName, State

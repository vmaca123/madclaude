# 작업 스케줄러에 jbu-hub-advice를 등록한다. 매일 07:10에 창 없이 `python -m hub advice`를 돌린다.
# (Claude 아침 조언 → PII 가드레일 게이트웨이 경유 → data/private/advice.json → 클라우드 대시보드 '오늘' 탭)
# 다시 실행하면 같은 이름의 작업을 덮어쓴다. 관리자 권한은 필요 없다.
#   powershell -ExecutionPolicy Bypass -File scripts\register-advice-task.ps1
$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$pythonw = Join-Path (Split-Path -Parent (Get-Command python).Source) "pythonw.exe"
if (-not (Test-Path $pythonw)) { throw "pythonw.exe가 없음: $pythonw" }

$action = New-ScheduledTaskAction -Execute $pythonw -Argument "-X utf8 -m hub advice" -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -Daily -At (Get-Date -Hour 7 -Minute 10 -Second 0)
# 07:10에 PC가 꺼져 있었으면 켜진 뒤 한 번 돌린다.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -RunOnlyIfNetworkAvailable `
    -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew

Register-ScheduledTask -TaskName "jbu-hub-advice" -Action $action -Trigger $trigger -Settings $settings `
    -Description "개인 허브: Claude 아침 조언(LiteLLM + PII 가드레일) ($root)" -Force | Out-Null
Get-ScheduledTask -TaskName "jbu-hub-advice" | Select-Object TaskName, State

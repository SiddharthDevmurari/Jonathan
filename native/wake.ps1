# "Hey Jonathan" wake word. Uses the speech recognizer built into Windows (System.Speech), fully offline:
# no audio leaves the PC. It only knows the few phrases below, so it ignores everything else you say.
# Prints one line per event on stdout:
#   READY <culture>           listening
#   HEARD <confidence> <text> a wake phrase was recognized
#   NEAR <confidence> <text>  the engine rejected it, but its best guess was a wake phrase
#   ERROR <message>           could not start (no microphone, no English recognizer)
# Stdin: "pause" / "resume" / "quit".
# -Diag also prints LEVEL (mic loudness 0-100, every 2 s) and REJECTED lines.
# Self-test without a microphone:  powershell -File wake.ps1 -TestAudio   (speaks the phrases into a WAV and recognizes it)
param([switch]$TestAudio, [switch]$Diag)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$phrases = @(
  'hey jonathan', 'hi jonathan', 'hello jonathan', 'okay jonathan', 'ok jonathan',
  'hey john', 'jonathan', 'suno jonathan', 'arey jonathan'
)

function Out-Line([string]$s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }

try {
  $info = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers() |
    Where-Object { $_.Culture.Name -like 'en-*' } |
    Sort-Object { if ($_.Culture.Name -eq 'en-US') { 0 } elseif ($_.Culture.Name -eq 'en-IN') { 1 } else { 2 } } |
    Select-Object -First 1
  if (-not $info) { Out-Line 'ERROR no English speech recognizer is installed (Settings > Time & language > Speech)'; exit 3 }
  $eng = New-Object System.Speech.Recognition.SpeechRecognitionEngine($info)
  $choices = New-Object System.Speech.Recognition.Choices
  $choices.Add([string[]]$phrases)
  $gb = New-Object System.Speech.Recognition.GrammarBuilder
  $gb.Culture = $info.Culture
  $gb.Append($choices)
  $eng.LoadGrammar((New-Object System.Speech.Recognition.Grammar($gb)))
  # Real rooms and laptop mics give lower scores than the engine's strict default; Jonathan applies its own
  # confidence rules (src/engine/wake.js), so let more candidates through here.
  try { $eng.UpdateRecognizerSetting('CFGConfidenceRejectionThreshold', 20) } catch {}
  # No catch-all grammar by default: measured on a laptop mic, a dictation catch-all swallowed half of the real
  # wake phrases and a wildcard swallowed all of them. Ordinary speech is either rejected or forced into a weak
  # wake guess, which src/engine/wake.js drops by its score. JONATHAN_WAKE_OTHER=dictation|wildcard is for testing.
  $other = if ($env:JONATHAN_WAKE_OTHER) { $env:JONATHAN_WAKE_OTHER } else { 'none' }
  if ($other -eq 'dictation') {
    try { $d = New-Object System.Speech.Recognition.DictationGrammar; $d.Weight = 0.3; $d.Name = 'other'; $eng.LoadGrammar($d) } catch {}
  } elseif ($other -eq 'wildcard') {
    $w = New-Object System.Speech.Recognition.GrammarBuilder; $w.Culture = $info.Culture; $w.AppendWildcard()
    $wg = New-Object System.Speech.Recognition.Grammar($w); $wg.Name = 'other'; $eng.LoadGrammar($wg)
  }
} catch { Out-Line ("ERROR " + $_.Exception.Message); exit 3 }

if ($TestAudio) {
  $wav = Join-Path $env:TEMP ("jonathan-wake-test-" + [guid]::NewGuid().ToString('N') + '.wav')
  foreach ($p in @('hey jonathan', 'ok jonathan', 'open notepad')) {
    $syn = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $syn.SetOutputToWaveFile($wav); $syn.Speak($p); $syn.Dispose()
    $eng.SetInputToWaveFile($wav)
    $r = $eng.Recognize()
    $eng.SetInputToNull()
    if ($r -and $r.Grammar.Name -ne 'other') { Out-Line ("TEST '{0}' -> HEARD {1:N3} {2}" -f $p, $r.Confidence, $r.Text) }  # wake.js drops scores under 0.45
    else { Out-Line ("TEST '{0}' -> ignored" -f $p) }
  }
  Remove-Item $wav -ErrorAction SilentlyContinue
  exit 0
}

try { $eng.SetInputToDefaultAudioDevice() } catch { Out-Line 'ERROR no microphone found'; exit 4 }

$script:paused = $false
Register-ObjectEvent -InputObject $eng -EventName SpeechRecognized -SourceIdentifier wake | Out-Null
Register-ObjectEvent -InputObject $eng -EventName SpeechRecognitionRejected -SourceIdentifier rej | Out-Null
if ($Diag) {
  # Diagnostics: show the mic level and everything the recognizer hears or rejects.
  $global:wakePeak = 0
  Register-ObjectEvent -InputObject $eng -EventName AudioLevelUpdated -SourceIdentifier lvl | Out-Null
  $script:lastLvl = [DateTime]::Now
}
$eng.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
Out-Line ("READY " + $info.Culture.Name)

# Commands from Jonathan arrive on stdin. Reading stdin blocks (even "ReadLineAsync" does in Windows PowerShell),
# so a second runspace reads it and hands lines over in a queue; this loop never waits on it.
$queue = New-Object 'System.Collections.Concurrent.ConcurrentQueue[string]'
$rs = [runspacefactory]::CreateRunspace(); $rs.Open(); $rs.SessionStateProxy.SetVariable('queue', $queue)
$reader = [powershell]::Create(); $reader.Runspace = $rs
[void]$reader.AddScript({ while ($true) { $l = [Console]::In.ReadLine(); if ($null -eq $l) { $queue.Enqueue('quit'); break }; $queue.Enqueue($l.Trim()) } })
[void]$reader.BeginInvoke()
while ($true) {
  $ev = Wait-Event -SourceIdentifier wake -Timeout 1
  if ($ev) {
    $r = $ev.SourceEventArgs.Result
    Remove-Event -EventIdentifier $ev.EventIdentifier
    if (-not $script:paused -and $r.Grammar.Name -ne 'other') { Out-Line ("HEARD {0:N3} {1}" -f $r.Confidence, $r.Text) }
    elseif ($Diag) { Out-Line ("OTHER {0:N3} {1}" -f $r.Confidence, $r.Text) }
  }
  if ($Diag) {
    foreach ($e in @(Get-Event -SourceIdentifier lvl -ErrorAction SilentlyContinue)) { if ($e) { if ($e.SourceEventArgs.AudioLevel -gt $global:wakePeak) { $global:wakePeak = $e.SourceEventArgs.AudioLevel }; Remove-Event -EventIdentifier $e.EventIdentifier } }
    if (([DateTime]::Now - $script:lastLvl).TotalSeconds -ge 2) { Out-Line ("LEVEL " + $global:wakePeak); $global:wakePeak = 0; $script:lastLvl = [DateTime]::Now }
  }
  # A rejected result whose best guess is one of the wake phrases is reported as a near miss; wake.js decides.
  foreach ($e in @(Get-Event -SourceIdentifier rej -ErrorAction SilentlyContinue)) {
    if (-not $e) { continue }
    $a = $e.SourceEventArgs.Result.Alternates | Select-Object -First 1
    Remove-Event -EventIdentifier $e.EventIdentifier
    if ($a -and -not $script:paused -and $phrases -contains $a.Text.ToLower()) { Out-Line ("NEAR {0:N3} {1}" -f $a.Confidence, $a.Text) }
    elseif ($Diag) { Out-Line ("REJECTED " + $(if ($a) { "{0:N3} {1}" -f $a.Confidence, $a.Text } else { '(nothing)' })) }
  }
  $cmd = $null; $stop = $false
  while ($queue.TryDequeue([ref]$cmd)) {
    if ($cmd -eq 'quit') { $stop = $true }
    elseif ($cmd -eq 'pause') { $script:paused = $true }
    elseif ($cmd -eq 'resume') { $script:paused = $false }
  }
  if ($stop) { break }
}
$eng.RecognizeAsyncCancel()
$eng.Dispose()

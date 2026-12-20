# "Hey Jonathan" wake word. Uses the speech recognizer built into Windows (System.Speech), fully offline:
# no audio leaves the PC. It only knows the few phrases below, so it ignores everything else you say.
# Prints one line per event on stdout:
#   READY <culture>           listening
#   HEARD <confidence> <text> a wake phrase was recognized
#   ERROR <message>           could not start (no microphone, no English recognizer)
# Stdin: "pause" / "resume" / "quit".
# Self-test without a microphone:  powershell -File wake.ps1 -TestAudio   (speaks the phrases into a WAV and recognizes it)
param([switch]$TestAudio)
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
  # A catch-all dictation grammar soaks up ordinary speech, so "John said…" is not taken for the wake word.
  try { $d = New-Object System.Speech.Recognition.DictationGrammar; $d.Weight = 0.3; $d.Name = 'other'; $eng.LoadGrammar($d) } catch {}
} catch { Out-Line ("ERROR " + $_.Exception.Message); exit 3 }

if ($TestAudio) {
  $wav = Join-Path $env:TEMP ("jonathan-wake-test-" + [guid]::NewGuid().ToString('N') + '.wav')
  foreach ($p in @('hey jonathan', 'ok jonathan', 'open notepad')) {
    $syn = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $syn.SetOutputToWaveFile($wav); $syn.Speak($p); $syn.Dispose()
    $eng.SetInputToWaveFile($wav)
    $r = $eng.Recognize()
    $eng.SetInputToNull()
    if ($r -and $r.Grammar.Name -ne 'other') { Out-Line ("TEST '{0}' -> HEARD {1:N3} {2}" -f $p, $r.Confidence, $r.Text) }
    else { Out-Line ("TEST '{0}' -> ignored" -f $p) }
  }
  Remove-Item $wav -ErrorAction SilentlyContinue
  exit 0
}

try { $eng.SetInputToDefaultAudioDevice() } catch { Out-Line 'ERROR no microphone found'; exit 4 }

$script:paused = $false
Register-ObjectEvent -InputObject $eng -EventName SpeechRecognized -SourceIdentifier wake | Out-Null
$eng.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)
Out-Line ("READY " + $info.Culture.Name)

$stdin = [Console]::In
$readTask = $stdin.ReadLineAsync()
while ($true) {
  $ev = Wait-Event -SourceIdentifier wake -Timeout 1
  if ($ev) {
    $r = $ev.SourceEventArgs.Result
    Remove-Event -EventIdentifier $ev.EventIdentifier
    if (-not $script:paused -and $r.Grammar.Name -ne 'other') { Out-Line ("HEARD {0:N3} {1}" -f $r.Confidence, $r.Text) }
  }
  if ($readTask.IsCompleted) {
    $cmd = $readTask.Result
    if ($null -eq $cmd -or $cmd -eq 'quit') { break }
    if ($cmd -eq 'pause') { $script:paused = $true }
    if ($cmd -eq 'resume') { $script:paused = $false }
    $readTask = $stdin.ReadLineAsync()
  }
}
$eng.RecognizeAsyncCancel()
$eng.Dispose()

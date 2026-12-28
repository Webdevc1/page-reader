# Reads the text in pictures with the text reader that comes with Windows 10 and 11, and says where every line is.
# Offline, no graphics card. -List: a text file with one picture path per line. -Capture: first take a picture of
# the window in front and save it there. Answers with JSON: { title, pid, pages: [{ w, h, lines: [{ t, x, y, w, h }] }] }
param([string]$List, [string]$Capture)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
$title = ''; $owner = 0; $paths = @()

if ($Capture) {
  Add-Type -TypeDefinition @'
using System; using System.Text; using System.Runtime.InteropServices;
public struct ReaderRect { public int Left, Top, Right, Bottom; }
public static class ReaderWin {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out ReaderRect r);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out ReaderRect r, int size);
}
'@
  [void][ReaderWin]::SetProcessDPIAware()
  $win = [ReaderWin]::GetForegroundWindow()
  $text = New-Object System.Text.StringBuilder 512
  [void][ReaderWin]::GetWindowText($win, $text, 512); $title = $text.ToString()
  $id = [uint32]0; [void][ReaderWin]::GetWindowThreadProcessId($win, [ref]$id); $owner = [int]$id
  $r = New-Object ReaderRect
  if ([ReaderWin]::DwmGetWindowAttribute($win, 9, [ref]$r, 16) -ne 0) { [void][ReaderWin]::GetWindowRect($win, [ref]$r) }
  $w = $r.Right - $r.Left; $h = $r.Bottom - $r.Top
  if ($w -lt 50 -or $h -lt 50) { throw 'there is no window in front' }
  $shot = New-Object System.Drawing.Bitmap $w, $h
  $g = [System.Drawing.Graphics]::FromImage($shot)
  $g.CopyFromScreen($r.Left, $r.Top, 0, 0, $shot.Size); $g.Dispose()
  # small screen letters are read much better at twice the size
  $k = if ($w -le 2000) { 2 } else { 1 }
  $big = New-Object System.Drawing.Bitmap ($w * $k), ($h * $k)
  $g = [System.Drawing.Graphics]::FromImage($big); $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.DrawImage($shot, 0, 0, $w * $k, $h * $k); $g.Dispose()
  $big.Save($Capture, [System.Drawing.Imaging.ImageFormat]::Png); $big.Dispose(); $shot.Dispose()
  $paths = @($Capture)
} else { $paths = @(Get-Content -LiteralPath $List -Encoding UTF8 | Where-Object { $_ }) }

$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1
function Wait-For($op, [type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  if (-not $task.Wait(30000)) { throw 'the text reader took too long' }
  $task.Result
}
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if ($null -eq $engine) { $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'en-US')) }
if ($null -eq $engine) { throw 'Windows has no text reader installed for your language' }

$pages = New-Object System.Collections.ArrayList
foreach ($p in $paths) {
  $file = Wait-For ([Windows.Storage.StorageFile]::GetFileFromPathAsync($p)) ([Windows.Storage.StorageFile])
  $stream = Wait-For ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
  try {
    $decoder = Wait-For ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Wait-For ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Wait-For ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $lines = New-Object System.Collections.ArrayList
    foreach ($line in $result.Lines) {
      # a wide gap between two words means two columns or panels side by side: make that two lines
      $say = ''; $x0 = 1e9; $y0 = 1e9; $x1 = 0; $y1 = 0
      foreach ($word in $line.Words) {
        $b = $word.BoundingRect
        if ($say -and ($b.X - $x1) -gt (1.8 * [Math]::Max($y1 - $y0, $b.Height))) {
          [void]$lines.Add(@{ t = $say; x = [int]$x0; y = [int]$y0; w = [int]($x1 - $x0); h = [int]($y1 - $y0) })
          $say = ''; $x0 = 1e9; $y0 = 1e9; $x1 = 0; $y1 = 0
        }
        $say = if ($say) { $say + ' ' + $word.Text } else { $word.Text }
        $x0 = [Math]::Min($x0, $b.X); $y0 = [Math]::Min($y0, $b.Y); $x1 = [Math]::Max($x1, $b.X + $b.Width); $y1 = [Math]::Max($y1, $b.Y + $b.Height)
      }
      if ($say) { [void]$lines.Add(@{ t = $say; x = [int]$x0; y = [int]$y0; w = [int]($x1 - $x0); h = [int]($y1 - $y0) }) }
    }
    [void]$pages.Add(@{ w = $bitmap.PixelWidth; h = $bitmap.PixelHeight; lines = $lines.ToArray() })
  } finally { $stream.Dispose() }
}
[Console]::Out.Write((ConvertTo-Json -InputObject @{ title = $title; pid = $owner; pages = $pages.ToArray() } -Depth 6 -Compress))

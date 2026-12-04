$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$project = Split-Path -Parent $PSScriptRoot
$source = [Drawing.Image]::FromFile((Join-Path $project 'assets/icon.png'))
$resources = Join-Path $project 'android/app/src/main/res'
$background = [Drawing.ColorTranslator]::FromHtml('#0d1117')

function Write-LauncherIcon($path, [int]$size, [bool]$round, [bool]$adaptive) {
    $image = [Drawing.Bitmap]::new($size, $size)
    $graphics = [Drawing.Graphics]::FromImage($image)
    $brush = [Drawing.SolidBrush]::new($background)
    $mask = [Drawing.Drawing2D.GraphicsPath]::new()
    try {
        $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $graphics.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        if ($round) {
            $graphics.FillEllipse($brush, 0, 0, $size, $size)
            $mask.AddEllipse(0, 0, $size, $size)
            $graphics.SetClip($mask)
        } elseif (!$adaptive) {
            $graphics.Clear($background)
        }

        $extent = [int]($size * $(if ($adaptive) { 0.62 } else { 0.94 }))
        $inset = [int](($size - $extent) / 2)
        if ($adaptive) {
            $mask.AddEllipse($inset, $inset, $extent, $extent)
            $graphics.SetClip($mask)
        }
        $graphics.DrawImage($source, $inset, $inset, $extent, $extent)
        $image.Save($path, [Drawing.Imaging.ImageFormat]::Png)
    } finally {
        $mask.Dispose()
        $brush.Dispose()
        $graphics.Dispose()
        $image.Dispose()
    }
}

$densities = [ordered]@{
    mdpi = @(48, 108)
    hdpi = @(72, 162)
    xhdpi = @(96, 216)
    xxhdpi = @(144, 324)
    xxxhdpi = @(192, 432)
}
try {
    foreach ($density in $densities.Keys) {
        $directory = Join-Path $resources "mipmap-$density"
        $launcher, $adaptive = $densities[$density]
        Write-LauncherIcon (Join-Path $directory 'ic_launcher.png') $launcher $false $false
        Write-LauncherIcon (Join-Path $directory 'ic_launcher_round.png') $launcher $true $false
        Write-LauncherIcon (Join-Path $directory 'ic_launcher_foreground.png') $adaptive $false $true
    }
} finally {
    $source.Dispose()
}

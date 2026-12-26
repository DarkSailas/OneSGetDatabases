# OneSGetDatabases build and publish script (.NET 10 / C# 14)
param (
    [string]$Configuration = "Release",
    [string]$OutputDir = "$PSScriptRoot\publish",
    [switch]$RunTests = $true,
    [switch]$SelfContained = $false
)

$ErrorActionPreference = "Stop"

# Prefer the user SDK when PATH only exposes a runtime.
if (!(Get-Command dotnet -ErrorAction SilentlyContinue) -or !(dotnet --list-sdks | Select-String '^10\.')) {
    $sdk = Join-Path $env:LOCALAPPDATA 'Microsoft\dotnet'
    if (Test-Path "$sdk\dotnet.exe") { $env:PATH = "$sdk;$env:PATH" }
}

function Invoke-DotNet {
    & dotnet @args
    if ($LASTEXITCODE -ne 0) { throw "dotnet exited with code $LASTEXITCODE." }
}

$moscow = [TimeZoneInfo]::FindSystemTimeZoneById("Russian Standard Time")
$buildDate = [TimeZoneInfo]::ConvertTimeFromUtc([DateTime]::UtcNow, $moscow)
$buildDateArg = "-p:BuildDate=$($buildDate.ToString('dd.MM.yyyy HH:mm', [Globalization.CultureInfo]::InvariantCulture))"

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host " Building OneSGetDatabases (.NET 10 / C# 14)" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan

# 1. Restore
Write-Host "`n[1/4] Restoring NuGet packages..." -ForegroundColor Yellow
Invoke-DotNet restore "$PSScriptRoot\OneSGetDatabases.slnx" --verbosity minimal

# 2. Build
Write-Host "`n[2/4] Compiling solution ($Configuration)..." -ForegroundColor Yellow
Invoke-DotNet build "$PSScriptRoot\OneSGetDatabases.slnx" -c $Configuration --no-restore $buildDateArg

# 3. Tests
if ($RunTests) {
    Write-Host "`n[3/4] Running unit tests..." -ForegroundColor Yellow
    Invoke-DotNet test "$PSScriptRoot\tests\OneSGetDatabases.Tests\OneSGetDatabases.Tests.csproj" -c $Configuration --no-build --logger "console;verbosity=minimal"
} else {
    Write-Host "`n[3/4] Skipping tests." -ForegroundColor DarkGray
}

# 4. Publish
Write-Host "`n[4/4] Publishing Web Windows Service..." -ForegroundColor Yellow

$webPublishDir = Join-Path $OutputDir "Web"
$stagingRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$stagingDir = Join-Path $stagingRoot ("OneSGetDatabases-publish-" + [Guid]::NewGuid().ToString("N"))

$webArgs = @("publish", "$PSScriptRoot\src\OneSGetDatabases.Web\OneSGetDatabases.Web.csproj", "-c", $Configuration, "-o", $stagingDir, $buildDateArg)
if ($SelfContained) {
    $webArgs += "-r", "win-x64", "--self-contained", "true", "-p:PublishSingleFile=true"
} else {
    $webArgs += "--no-build"
}

try {
    Invoke-DotNet @webArgs
    [void][IO.Directory]::CreateDirectory($webPublishDir)
    Write-Host "  -> Copying the build to $webPublishDir..." -ForegroundColor DarkGray
    foreach ($item in Get-ChildItem -LiteralPath $stagingDir -Force) {
        $destination = Join-Path $webPublishDir $item.Name
        if ($item.Name -like "appsettings*.json" -and (Test-Path -LiteralPath $destination)) { continue }
        Copy-Item -LiteralPath $item.FullName -Destination $webPublishDir -Recurse -Force
    }
} finally {
    if (Test-Path -LiteralPath $stagingDir) {
        $resolvedStage = (Resolve-Path -LiteralPath $stagingDir).ProviderPath
        if ((Split-Path -Parent $resolvedStage) -eq $stagingRoot.TrimEnd([IO.Path]::DirectorySeparatorChar) -and
            (Split-Path -Leaf $resolvedStage) -match '^OneSGetDatabases-publish-[0-9a-f]{32}$') {
            Remove-Item -LiteralPath $resolvedStage -Recurse -Force
        }
    }
}

Write-Host "`n==========================================" -ForegroundColor Green
Write-Host " Build and publish completed successfully!" -ForegroundColor Green
Write-Host " Service & Web Directory: $webPublishDir" -ForegroundColor Green
Write-Host "==========================================" -ForegroundColor Green

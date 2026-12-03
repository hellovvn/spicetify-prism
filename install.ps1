# Installs (or updates) Prism, a Spicetify custom app.
#
#   iwr -useb https://raw.githubusercontent.com/hellovvn/spicetify-prism/main/install.ps1 | iex
#
# What it does, and nothing else:
#   1. checks that Spicetify is installed
#   2. downloads prism-<version>.zip from the latest GitHub release
#   3. puts it in Spicetify's CustomApps\prism folder (replacing an older Prism)
#   4. turns it on: spicetify config custom_apps prism, then spicetify apply
# Run it again any time to update. Your Prism settings are kept (they live in Spotify).

& {
  $ErrorActionPreference = "Stop"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

  function Say($text) { Write-Host "Prism: $text" -ForegroundColor Magenta }

  # 1. Spicetify
  if (-not (Get-Command spicetify -ErrorAction SilentlyContinue)) {
    Say "Spicetify isn't installed. Install it first: https://spicetify.app/docs/getting-started"
    return
  }
  $configFile = (spicetify -c | Select-Object -Last 1).Trim()
  $customApps = Join-Path (Split-Path $configFile -Parent) "CustomApps"
  New-Item -ItemType Directory -Force -Path $customApps | Out-Null

  # 2. Latest release
  Say "Looking for the latest version..."
  $release = Invoke-RestMethod -Uri "https://api.github.com/repos/hellovvn/spicetify-prism/releases/latest" -Headers @{ "User-Agent" = "prism-installer" }
  $asset = $release.assets | Where-Object { $_.name -like "prism-*.zip" } | Select-Object -First 1
  if (-not $asset) {
    Say "The latest release ($($release.tag_name)) has no prism zip. Please report this on GitHub."
    return
  }

  $work = Join-Path ([IO.Path]::GetTempPath()) ("prism-install-" + [Guid]::NewGuid())
  New-Item -ItemType Directory -Path $work | Out-Null
  try {
    $zip = Join-Path $work $asset.name
    Say "Downloading $($asset.name)..."
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing

    # Check the download against the checksum GitHub lists for the release file.
    $digest = [string]$asset.digest
    if ($digest -like "sha256:*") {
      $expected = $digest.Substring(7).ToLowerInvariant()
      $actual = (Get-FileHash -Algorithm SHA256 -Path $zip).Hash.ToLowerInvariant()
      if ($actual -ne $expected) {
        Say "The download is damaged (its checksum doesn't match GitHub's). Nothing was changed. Please try again."
        return
      }
    } else {
      Say "GitHub lists no checksum for this file, so the download wasn't checked."
    }

    Expand-Archive -Path $zip -DestinationPath $work -Force

    $newApp = Join-Path $work "prism"
    if (-not (Test-Path (Join-Path $newApp "manifest.json"))) {
      Say "The download doesn't look right (no prism\manifest.json). Nothing was changed."
      return
    }

    # 3. Replace only the prism folder. The old one is set aside first and only deleted once
    #    the new one is in place; if copying fails, the old one is put back.
    #    (Copy-Item, not Move-Item: the temp folder can be on another drive.)
    $target = Join-Path $customApps "prism"
    $backup = Join-Path $customApps "prism.old-backup"
    if (Test-Path $backup) { Remove-Item -Recurse -Force $backup }
    $hadOld = Test-Path $target
    if ($hadOld) { Rename-Item -Path $target -NewName "prism.old-backup" }
    try {
      Copy-Item -Path $newApp -Destination $target -Recurse
    } catch {
      if (Test-Path $target) { Remove-Item -Recurse -Force $target -ErrorAction SilentlyContinue }
      if ($hadOld) { Rename-Item -Path $backup -NewName "prism" }
      Say "Couldn't copy Prism into $customApps. Your old Prism was kept. ($($_.Exception.Message))"
      return
    }
    if ($hadOld) { Remove-Item -Recurse -Force $backup -ErrorAction SilentlyContinue }
    Say "Installed $($release.tag_name) in $target"
  } finally {
    Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
  }

  # 4. Turn it on (only add it to the list if it isn't there yet)
  $apps = (spicetify config custom_apps | Out-String)
  if ($apps -notmatch "(^|\s|\|)prism(\s|\||$)") { spicetify config custom_apps prism | Out-Null }
  spicetify apply

  Say "Done. Open Spotify and click the Prism star in the top bar."
}

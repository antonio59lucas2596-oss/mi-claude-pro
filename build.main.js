name: Compilar Mi Claude PRO
on:
  workflow_dispatch:
permissions:
  contents: write
jobs:
  build:
    runs-on: windows-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20 }
      - name: Configurar repositorio de actualizaciones
        shell: pwsh
        run: '"{""repo"":""${{ github.repository }}""}" | Out-File -Encoding ascii src/config.json'
      - name: Descargar llama.cpp (motor de IA, código abierto)
        shell: pwsh
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          $rel = gh api repos/ggml-org/llama.cpp/releases/latest | ConvertFrom-Json
          $a = $rel.assets | Where-Object { $_.name -like '*bin-win-cpu-x64.zip' } | Select-Object -First 1
          if (-not $a) { $a = $rel.assets | Where-Object { $_.name -like '*bin-win-avx2-x64.zip' } | Select-Object -First 1 }
          if (-not $a) { throw 'No se encontró el paquete de Windows de llama.cpp' }
          Invoke-WebRequest $a.browser_download_url -OutFile llama.zip
          Expand-Archive llama.zip -DestinationPath llama_tmp
          $exe = Get-ChildItem llama_tmp -Recurse -Filter llama-server.exe | Select-Object -First 1
          if (-not $exe) { throw 'llama-server.exe no está en el paquete' }
          Copy-Item "$($exe.DirectoryName)\*" resources\llama -Recurse -Force
      - name: Descargar whisper.cpp (dictado por voz, código abierto)
        shell: pwsh
        env:
          GH_TOKEN: ${{ github.token }}
        run: |
          $rel = gh api repos/ggml-org/whisper.cpp/releases/latest | ConvertFrom-Json
          $a = $rel.assets | Where-Object { $_.name -eq 'whisper-bin-x64.zip' } | Select-Object -First 1
          if (-not $a) { throw 'No se encontró el paquete de Windows de whisper.cpp' }
          Invoke-WebRequest $a.browser_download_url -OutFile whisper.zip
          Expand-Archive whisper.zip -DestinationPath whisper_tmp
          $exe = Get-ChildItem whisper_tmp -Recurse -Filter whisper-cli.exe | Select-Object -First 1
          if (-not $exe) { throw 'whisper-cli.exe no está en el paquete' }
          New-Item -ItemType Directory -Force resources\whisper | Out-Null
          Copy-Item "$($exe.DirectoryName)\*" resources\whisper -Recurse -Force
      - run: npm install
      - run: npm run dist
      - name: Firmar y publicar
        shell: pwsh
        env:
          UPDATE_PRIVATE_KEY: ${{ secrets.UPDATE_PRIVATE_KEY }}
          GH_TOKEN: ${{ github.token }}
        run: |
          node scripts/sign.js
          $v = (Get-Content package.json | ConvertFrom-Json).version
          gh release create "v$v" "dist/Mi-Claude-PRO-Setup-$v.exe" dist/latest.json dist/models.json dist/models.json.sig --title "Mi Claude PRO $v" --notes "Versión $v"

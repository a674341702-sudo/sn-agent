# Third-party acknowledgements

SN智能体参考以下公开项目的产品工作流与技术设计：

- MoneyPrinterTurbo — https://github.com/harry0703/MoneyPrinterTurbo — MIT License.
- Pixelle-Video — https://github.com/ATH-MaaS/Pixelle-Video — Apache License 2.0.
- 小智视频底座（用户维护的参考仓库）— https://github.com/a674341702-sudo/xiaozhi-video-studio — its README states that it is based on Viz and follows the upstream MIT license.

本轮 SN 新增实现为针对当前轻量网页架构独立编写的工作流逻辑，没有整仓复制上述项目的代码或资源。若后续直接移植任何上游源文件、模板、图片、音频或字体，必须先逐项核实许可证、版权声明、NOTICE 与素材授权，并将对应声明随 SN 分发。


## CC0 background music

- AERIS MUSIC, *Quiet Room* and *Horizon Monolith* — https://github.com/farmmer938-lgtm/aeris-cc0-music — CC0 1.0 Universal. SN downloads the two MP3 files during the Pages build from pinned commit `51ab767ca32558ae5686344fc3b29c7a4498b145`; the upstream README and LICENSE dedicate the tracks to the public domain, including commercial use.


## Additional CC0 music library

- Keynata Commons — selected MP3 tracks from https://github.com/carf-coder/keynata-commons — CC0 1.0. SN pins source commit `f4b3d0582c7a1ecb725634383ccd41379d2587a2` and downloads selected generated tracks during the Pages / CloudBase build. The upstream library dedicates the generated tracks to CC0 1.0, including commercial use. Track selections added: `classical_piano_5702`, `classical_duo_24016`, `jpop_3piece_22007`, `rock_standard_10020`.


## Curated CC0 promotional music (Clipwright Music)

- Source: https://github.com/OlegTestov/clipwright-music, release `v2`, source commit `342e3684efab73c9cc1b14dd1c5d14a5fe579181`. Upstream README states that the selected FreePD tracks are CC0 1.0 and the selected HoliznaCC0 / Free Music Archive tracks are CC0 1.0, with commercial use permitted and no attribution required. SN downloads only the following selected instrumental tracks during the Pages and CloudBase builds; the build verifies each downloaded file against the SHA-256 digest published by the GitHub release API:

| SN file | Upstream track | SHA-256 |
|---|---|---|
| `fma-doodles.mp3` | `fma-holiznacc0-doodles-lofi-happy-mp3.mp3` | `84db72387b14fa51294ba76a0bb3f72f39172527e5eb7964da8567596561ae72` |
| `fma-going-home.mp3` | `fma-holiznacc0-going-home.mp3` | `fd62a8ab5999c0b9d972b623156bf24126476ec754c7425e369d5a304d491651` |
| `fma-infinite-echoes.mp3` | `fma-holiznacc0-infinite-echoes-lofi-dreamy-soft.mp3` | `0e526a82107409f9937974100dd176e4f5b6c0af115ce6ad8f68d36dc2fd1702` |
| `fma-saturation.mp3` | `fma-holiznacc0-saturation-lofi-calm-relaxed.mp3` | `340a14dffd98001edbae1e7da16e2b9f8f54e0687cd215fa5dfc0b351f4777c2` |
| `fma-tranquil.mp3` | `fma-holiznacc0-tranquil-mindscape-lofi-happy-reflection.mp3` | `488d9693c13e44c5213c0647ee89ea91b21e17d9ac602225a78ee089720134c0` |
| `fma-walking.mp3` | `fma-holiznacc0-walking-away-lofi-peaceful-motivating.mp3` | `fd8a618a4076b76f02f69414d6beb4ad7ddf3b8c26164085bd6dc1a9fd2f7610` |
| `freepd-aquarium.mp3` | `freepd-aquarium.mp3` | `1f52f8d577c4ff6cc56c9acef25793c1d15c614dd2625f48772a9f4f63e8583d` |
| `freepd-energizing.mp3` | `freepd-energizing.mp3` | `6b6f002c9721debbdb4a870fd7a084ec920761a064ca0333ad603e6348a538a4` |
| `freepd-inspiration.mp3` | `freepd-inspiration.mp3` | `a254227da398809c79a0c753073a3a92c7341672abc92bb0166b6326e126f0b4` |
| `freepd-meditating.mp3` | `freepd-meditating-beat.mp3` | `e498c2015a413e6cba5ab8dbef2a60cdebf7c4d4a97f9edd84851752ff49d3b6` |

The selected FreePD and HoliznaCC0 tracks are explicitly marked as CC0 by the upstream project; tracks from the separate Lyria-generated subset were deliberately not selected. The release metadata SHA-256 checks protect the build from silently accepting changed or corrupted audio files.

# MiniMax-H3-Image 可视化展示

这是一个 MiniMax-H3-Image（33.1B）的三维交互架构导览。跟着提示词和参考图的路径，可以依次看到条件编码、三维因果卷积编码、50 层单流扩散主干、6 步 PDD 去噪，以及 24 层二维 ViT 如何重建图像。页面在浏览器中使用 WebGL2 运行。

画面用较少的格子演示各步计算，方块名称下标出模型的真实维度。展示用的权重和计算数值不是真实模型的推理结果；末尾用当前模式的示例图 RGB 值演示颜色列如何重排成像素块并拼成图像。

四种模式（单图编辑、文生图 2K、多图编辑、4K 文生图）的竖排词元列表使用 [MiniMax-H3-Image 官方分词词表](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/tokenizer/tokenizer.json)中的真实词条和特殊符号。中文词片从完整的 6 字节 UTF-8 序列开始，按照官方 Qwen3 BPE 规则逐步合并并查出词表 ID；`<|vision_start|>`（151652）和 `<|image_pad|>`（151655）是官方视觉特殊符号。

## 打开方式

- [**在线打开交互可视化**](https://tristan-me.github.io/image-inference-architecture-visualization/)，使用支持 WebGL2 的浏览器即可。
- **本地打开**：下载此文件夹，保留 `index.html` 和旁边的 `narration/` 目录，再用支持 WebGL2 的现代浏览器打开 `index.html`。画面、配音和配乐都可以离线使用。

## 交互说明

- 选择单图编辑、文生图 2K、多图编辑或 4K 文生图，查看不同输入如何经过同一套结构。
- 选择章节后点击“开始播放”，或按空格键播放、暂停和继续。播放时会同步播放普通话旁白，并高亮侧栏对应内容。单段播放会在讲完后停住，点击“连播到结尾”可连续播放后续章节。
- 拖动左侧的章节时间条或段落下方的时间条可以定位，继续播放时会从同一位置接上配音。可点击“配音已开启”静音，动画仍按讲解节奏播放。
- 背景音乐会随导览暂停、跳转和继续。点击“配乐已开启”可单独关闭背景音乐。
- 拖动中间分隔线调整侧栏宽度，或缩放浏览器窗口，右侧三维视口会随之调整，保持当前参与运算的张量可见。
- 左键拖动平移；按住 `Ctrl` 并拖动，或使用右键拖动，可以旋转视角；滚轮或触控板捏合可缩放。
- 将鼠标悬停在张量格上，可查看该位置的计算公式与上游依赖；“全图”和“放大数值”可快速调整观察范围。

## 导览顺序

1. 总览：全链路结构
2. 视觉编码：切块、27 层 ViT 与双路合块
3. 分词嵌入与语言解码（第 50 层）
4. 前置卷积与残差块（ResNet）
5. 三维卷积编码器（6 级下采样）
6. Refiner 与单流序列打包
7. 时间嵌入、AdaLN 与 3D RoPE
8. DiT 全注意力（56 头）
9. SwiGLU 与 50 层主干
10. PDD 六步去噪
11. 24 层 2D-ViT 解码与生成图像

## 架构概览

1. **输入与条件编码**：提示词转成 UTF-8 字节，Qwen3 BPE 将字节合并成词片，再用词片的整数 ID 从词表中取出 5120 维向量。Qwen3-VL 视觉编码器处理参考图：相邻 2×2 图块的四个 1152 维向量先拼成 4608 维，再投影到 5120 维；第 9、17、25 层还各留一组 DeepStack 特征，依次加入语言解码器前 3 层。文本和视觉词元经过前 50 层后，取 `hidden_states[50]` 作为条件。文生图没有参考图输入。
2. **空间潜变量**：参考图还会进入 6 级三维卷积 VAE 编码器，得到 24 通道潜变量；编码器不含自注意力。编辑时，潜变量用于构造参考锚点。
3. **对齐与打包**：语义条件先经过投影和两层 Token Refiner，再与参考锚点、目标高斯噪声块依次排成一条序列，每列都是 5376 维。
4. **单流去噪**：50 层 DiT 用注意力和前馈网络逐层更新序列，每层也根据当前时间调整计算。PDD 用六个专属输出头分六步更新目标潜变量。
5. **像素重建**：24 层二维 ViT 解码器处理干净潜变量；各层用 16 头 × 64 维注意力，并对 Q、K 做 RMSNorm 和二维 RoPE。第 24 层输出经过 LayerNorm(1024) 和像素头，每列得到 768 个颜色值，再排成 16×16 的 RGB 小块并拼成图像。

在多层接力演示中，第 2 层接过第 1 层的整张输出张量，用自己的独立权重并行走完本层步骤；算完后整张输出沿侧边回传折线回到上方，替代输入成为第 3 层的输入，后续各层依次循环加快。

## 本地预览

可在此目录执行 `python -m http.server 5188`，然后打开 `http://127.0.0.1:5188/`。旁白使用预先合成的普通话 MP3，时间点和讲稿保存在 `narration/tracks.js`。

背景音乐为 Kevin MacLeod（Incompetech）的 [《Ambiment》](https://commons.wikimedia.org/wiki/File:Ambiment_(ISRC_USUAN1100630).mp3)，采用 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 许可。本站按参考图和纯文本导览的时长分别截取，并调整音量、添加首尾淡化后重新编码。

## 上游代码

本项目基于 Brendan Bycroft 的 [llm-viz](https://github.com/bbycroft/llm-viz) 可视化代码改造。上游版权：Copyright (c) 2023-2026 Brendan Bycroft，许可条款见[上游 MIT License](https://github.com/bbycroft/llm-viz/blob/main/LICENSE)。上游个人主页和第三方素材不属于该 MIT 授权范围，具体见其项目说明。

## 参考文献（References）

- MiniMax AI. [MiniMax-H3-Image 官方仓库](https://github.com/MiniMax-AI/MiniMax-H3-Image)；[模型卡与权重](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image)。
- Hugging Face Diffusers. [MiniMax-H3-Image VAE 实现](https://github.com/huggingface/diffusers/blob/main/src/diffusers/models/autoencoders/autoencoder_kl_minimax_h3_image.py)；MiniMax AI. [VAE 配置](https://huggingface.co/MiniMaxAI/MiniMax-H3-Image/blob/main/vae/config.json)。
- Brendan Bycroft. [LLM Visualization](https://bbycroft.net/llm)。
- Qwen Team. [Qwen3-VL 官方仓库](https://github.com/QwenLM/Qwen3-VL)；Bai et al., [Qwen3-VL Technical Report](https://arxiv.org/abs/2511.21631)。
- Peebles & Xie. [Scalable Diffusion Models with Transformers (DiT)](https://openaccess.thecvf.com/content/ICCV2023/html/Peebles_Scalable_Diffusion_Models_with_Transformers_ICCV_2023_paper.html), ICCV 2023。
- Lipman et al. [Flow Matching for Generative Modeling](https://openreview.net/forum?id=PqvMRDCJT9t), ICLR 2023。
- Liu, Gong & Liu. [Flow Straight and Fast: Learning to Generate and Transfer Data with Rectified Flow](https://openreview.net/forum?id=XVjTT1nw5z), ICLR 2023。
- Su et al. [RoFormer: Enhanced Transformer with Rotary Position Embedding (RoPE)](https://arxiv.org/abs/2104.09864), 2024。
- Shazeer. [GLU Variants Improve Transformer (SwiGLU)](https://arxiv.org/abs/2002.05202), 2020。
- Zhang & Sennrich. [Root Mean Square Layer Normalization (RMSNorm)](https://proceedings.neurips.cc/paper_files/paper/2019/hash/1e8a19426224ca89e83cef47f1e7f53b-Abstract.html), NeurIPS 2019。
- Wu & He. [Group Normalization (GroupNorm)](https://openaccess.thecvf.com/content_ECCV_2018/html/Yuxin_Wu_Group_Normalization_ECCV_2018_paper.html), ECCV 2018。
- Dosovitskiy et al. [An Image Is Worth 16x16 Words: Transformers for Image Recognition at Scale (ViT)](https://arxiv.org/abs/2010.11929), ICLR 2021。

## 上游可视化引擎的许可声明

```text
MIT License

Copyright (c) 2023-2026 Brendan Bycroft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

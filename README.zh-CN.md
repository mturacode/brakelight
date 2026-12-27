<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/banner-dark.svg"><img src="docs/banner-light.svg" alt="brakelight" width="100%"></picture></p>

<p align="center"><a href="README.md">English</a></p>

一条消息，四十个子代理，一周的额度没了。`brakelight` 从你自己的日志里学习子代理的开销，在一轮对话变大时做出预测，失控之前先问你。

```sh
npx github:mturacode/brakelight
```

上面的命令只读日志，不改任何东西。安装为插件：

```sh
# Claude Code, 在对话里输入
/plugin marketplace add mturacode/brakelight
/plugin install brakelight@brakelight

# Codex
codex plugin marketplace add mturacode/brakelight
codex plugin add brakelight@brakelight
```

Codex 会先让你确认信任插件的 hooks，确认后才会生效。

- 当一轮对话很可能吃掉你每周额度的 10% 时才会出声。
- Claude Code 会询问你。Codex 的 hook 不能提问，所以会直接拦下。下一条消息以 `brakelight ok` 开头即可放行。只有你亲手输入才算数，代理自己放行不了。
- Claude Code 的额度读数只给状态栏，运行 `brakelight setup` 后才能显示百分比。

完整说明、测试方法和限制见 [English README](README.md)。MIT 许可。

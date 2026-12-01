# 存储空间

::: info CLI 同步文档
本页自动同步自 CLI 仓库使用手册。先核对已安装版本与本页适用范围；Node.js 22.14+ 是 CLI 自身要求，不是运行时对子应用的要求。来源、发布状态及已知限制见[版本说明](/about)。
:::


## 适用对象
管理本人线上存储，或使用其中的文件发行资源；不会建立本地空间副本。

## 开始前条件
核对[版本与生产限制](../版本记录.md)、账号、空间名和对象ID；删除／覆盖前确认使用方。

## 任务流程

- 查看已有空间和用量，从[空间列表](../命令参考/storage.md#storage-bucket-list)和[存储用量](../命令参考/storage.md#storage-usage)开始。
- 已知空间名时，使用[文件列表](../命令参考/storage.md#storage-list)取得对象 ID，再按需[上传](../命令参考/storage.md#storage-upload)或[查看文件](../命令参考/storage.md#storage-show)。
- 要用已上传文件发行版本，按[从存储文件发行资源](../常见任务示例/存储文件发行.md)选择来源，按需导入元数据。

## 失败恢复
空间创建、空间删除、对象上传、覆盖或删除的结果未知时，保留操作 ID，先用 [storage recover](../命令参考/storage.md#storage-recover) 核验，再按确认结果收尾。

## 相关命令
[storage](../命令参考/storage.md) · [存储元数据导入](../命令参考/version.md#version-draft-import-storage) · [手册首页](../index.md)

---
outline: 2
---

# 用户相关 API 文档

## callLogin

从主题或插件打开节点所在环境的统一登录页。建议在用户点击时直接调用，避免浏览器拦截开窗。

- 桌面端和普通移动浏览器优先打开独立登录页。回到原节点后，运行时确认已登录会话，再交付回调。调用没有回调且页面也没有注册 `onLogin` 成功监听时，运行时刷新页面。
- 移动端在微信内或开窗失败时使用当前页登录，私密节点的登录按钮也走当前页。返回节点后页面重新加载，主题或插件应在初始化时通过 `getCurrentUser()` 读取用户，旧页面的回调随页面销毁。
- 登录回调只说明会话结果。要继续购买、签约或访问内容，先核对原操作及当下的授权状态。

### **参数**

- `callback`：登录结果回调函数
  - **`freelogApp.resultType.SUCCESS`**：登录成功
  - **`freelogApp.resultType.USER_CANCEL`**：用户取消登录

### **示例代码**

```ts
freelogApp.callLogin((status) => {
  if (status === freelogApp.resultType.SUCCESS) {
    console.log("登录成功");
  } else if (status === freelogApp.resultType.USER_CANCEL) {
    console.log("用户取消了登录");
  }
});
```

## callRegister

游客可调用 `freelogApp.callRegister(callback?: (status: number) => void): void`。在用户点击处理函数中直接调用，运行时会同步打开节点所在环境的用户站点 `/logon`。注册成功后，用户站点尝试自动登录。

- 微信以外的桌面和移动浏览器优先打开独立注册页。已有登录或注册窗口时，运行时复用原窗口和待完成的请求，保留原先打开的入口。
- 原节点保留时，返回节点或关闭注册页会触发会话检查。运行时确认已登录后，先更新 `getCurrentUser()` 可读取的用户信息，再执行 `onLogin` 成功监听及本次回调。本次回调只执行一次。未传回调且没有 `onLogin` 成功监听时，运行时刷新页面。
- 微信内或注册页开窗受阻时，运行时在当前页打开 `/logon`。自动登录成功后返回原节点，节点重新加载。主题或插件应在初始化时通过 `getCurrentUser()` 读取用户，旧页面的回调随页面销毁。

### 参数

- `callback` 为可选回调，接收会话状态。
  - `freelogApp.resultType.SUCCESS` 表示服务端已确认登录会话。
  - `freelogApp.resultType.USER_CANCEL` 表示用户通过桌面端错误提示取消请求，或认证窗口关闭后服务端确认未登录。

同一项后续操作应由 `callRegister` 回调或 `onLogin` 成功监听中的一处处理，避免重复执行。

### 示例代码

```ts
function handleRegisterClick() {
  freelogApp.callRegister((status) => {
    if (status === freelogApp.resultType.SUCCESS) {
      console.log(freelogApp.getCurrentUser());
    } else if (status === freelogApp.resultType.USER_CANCEL) {
      console.log("用户取消了认证");
    }
  });
}
```

## callLoginOut

**用途**：退出当前账号登录状态。
**说明**：登出后页面会自动刷新。

### **示例代码**

```ts
freelogApp.callLoginOut();
```

## onLogin

原节点页面保留时，监听本页登录或注册后的会话结果。运行时确认会话并更新用户信息后，先执行成功监听，再交付发起调用的回调。

### **参数**

- `resolve` 在运行时确认登录会话后执行。
- `reject` 在认证请求取消时执行。

### **示例代码**

```ts
freelogApp.onLogin(
  () => {
    console.log("登录成功");
  },
  () => {
    console.log("用户取消了认证");
  },
);
```

## onUserChange

**用途**：监听用户在其他页面切换账号的事件，并在当前页面触发回调。

本页发起登录或注册时，通过调用回调或 `onLogin` 处理这次会话结果。当前页回跳后，在初始化时调用 `getCurrentUser()`。

### **参数**

- `callback`：账号切换时触发的回调函数

### **示例代码**

```ts
freelogApp.onUserChange(() => {
  console.log("检测到账号切换，刷新数据");
});
```

## isUserChange

**用途**：检测用户在其他页面是否切换了账号。

### **返回值**

- `true`：账号已发生变化
- `false`：账号未变化

### **示例代码**

```ts
const hasChanged = freelogApp.isUserChange();
if (hasChanged) {
  console.log("检测到账号变化，重新加载数据");
}
```

## getCurrentUser

同步读取运行时已保存的当前消费者信息；未登录时可为空。不在每次调用时重新请求用户接口，与 CLI 发行账号缓存无关。

**用途**：获取当前登录用户的基本信息。

### **返回值**

| 字段        | 类型      | 说明           |
| ----------- | --------- | -------------- |
| `username`  | `string`  | 用户名称       |
| `headImage` | `string`  | 用户头像地址   |
| `isOwner`   | `boolean` | 是否节点拥有者 |
| `userId`    | `number`  | 用户ID         |

### **示例代码**

```ts
const userInfo = freelogApp.getCurrentUser();
if (userInfo) {
  console.log("用户名：", userInfo.username);
  console.log("用户头像：", userInfo.headImage);
} else {
  console.log("用户未登录");
}
```

## setUserData

本页用户数据三个方法返回 Axios 响应；成功 JSON 示例仅展示 `res.data` 业务响应体。当前实现为存储键加组件渲染名作用域，不是资源版本配置存储。

**用途**：保存或更新当前用户的自定义数据。

### **参数**

- `key`：自定义数据的键名
- `data`：要保存的数据对象（以JSON方式存储）

### **示例代码**

```ts
const userData = {
  visitCount: 55,
  adCount: 33,
};
freelogApp.setUserData("testData", userData).then((res) => {
  console.log("数据保存成功：", res.data);
});
```

**成功返回示例**：

```json
{
  "ret": 0,
  "errCode": 0,
  "msg": "success",
  "data": {
    "visitCount": 55,
    "adCount": 33
  }
}
```

## getUserData

**用途**：获取指定 `key` 下保存的用户数据。

### **参数**

- `key`：自定义数据的键名

### **示例代码**

```ts
freelogApp.getUserData("testData").then((res) => {
  console.log("获取到用户数据：", res.data);
});
```

**成功返回示例**：

```json
{
  "ret": 0,
  "errCode": 0,
  "msg": "success",
  "data": {
    "visitCount": 55,
    "adCount": 33
  }
}
```

## deleteUserData

**用途**：删除指定 `key` 下保存的用户数据。

### **参数**

- `key`：自定义数据的键名

### **示例代码**

```ts
freelogApp.deleteUserData("testData").then((res) => {
  console.log("数据删除成功");
});
```

**成功返回示例**：

```json
{
  "ret": 0,
  "errCode": 0,
  "msg": "success",
  "data": null
}
```

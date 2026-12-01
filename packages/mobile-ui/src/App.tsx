// import logo from './logo.svg';
// @ts-ignore

import "./App.scss";
import "@/assets/mobile/index.scss";
// import "antd-mobile/es/global/global.css"
// import "antd-mobile/es/global/theme-default.css"
import microApp from "@micro-zoe/micro-app";
import { FreelogLibrary, getNodeName } from "freelog-runtime-core";

import { useEffect, useRef, useState } from "react";
import NodeError from "./views/_statusComponents/nodeError";
const { loginCallback, loginErrorCallback, setUserInfo } = freelogAuth;

// import getBestTopology from "./topology/data";
import ThemeCancel from "./views/_statusComponents/themeCancel";
import {
  freelogAuth,
  freelogApp,
  init,
  getInfoByNameOrDomain,
  urls,
  buildAuthUrl,
  createLoginWindow,
  type AuthEntry,
  type LoginStatus,
} from "freelog-runtime-core";
import FI18n from "@/I18nNext";
import OutOf from "./views/outOf";
/**
 * 1.请求节点与用户信息 requestNodeInfo 判断节点网址是否正确
 * 2.判断dev环境，判断是否移动端且需要加载vconsole
 * 3.判断节点与主题情况
 * 4.加载主题
 *     4.1判断主题授权情况，没有授权需要授权UI进行授权操作
 * 5.授权操作：
 *     主题插件加载展品时发现未授权 主动提交给授权UI进行授权操作
 *     可支持单个展品id或多个展品id，支持回调函数
 *     也就是提供：
 *         1.针对单个展品，采用promise函数，可选是否立即弹出授权UI，await后返回状态，，
 *         2.针对单个或多个展品，采用回调函数，可选是否立即弹出授权UI，可以选择多次回调或一次回调，当有一个展品获得授权后（以后看是否支持取消单个展品）
 *           立即回调函数，主题插件就可以即时刷新呈现数据，，当只要一次回调，暂时不考虑只进行一次回调。
 *     授权UI根据提交的展品再次请求是否授权，维持一个待授权的列表
 *     授权成功后
 * 6.登录操作
 */
const {
  bindName,
  registerUI,
  clearEvent,
  endEvent,
  updateLock,
  updateEvent,
  reload,
  lowerUI,
  upperUI,
  callLoginCallback,
} = freelogAuth;
const { SUCCESS, USER_CANCEL } = freelogAuth.resultType;
const {
  NODE_FREEZED,
  THEME_NONE,
  THEME_ERROR,
  LOGIN,
  CONTRACT,
  LOGIN_OUT,
  USER_FREEZED,
  NODE_OFFLINE,
  NODE_PRIVATE,
  NODE_DELETED,
  NODE_NONE,
} = freelogAuth.eventType;
// let themeId = "";

function App() {
  const [events, setEvents] = useState([]);
  const [eventType, setEventType] = useState("");
  const [isOut, setIsOut] = useState(false);
  const loginFromAuth = useRef(false);
  const authLoginCallbacks = useRef<Array<(result: number) => void>>([]);
  const loginStatus = useRef<LoginStatus | null>(null);
  const currentPageLoginPending = useRef(false);
  const [loginWindow] = useState(() => createLoginWindow({
    onStatus(status, entry) {
      loginStatus.current = status;
      if (status === "blocked") loginInCurrentPage(entry);
    },
    checkCloseOnlyWhenVisible: true,
  }));
  const [outData, setOutData] = useState<any>(null);
  const [nodeInfoData, setNodeInfo] = useState<any>(null);
  const [themeAuthInfo, setThemeAuthInfo] = useState<any>(null);

  useEffect(() => {
    function resetLoginNavigation(event: PageTransitionEvent) {
      if (event.persisted && currentPageLoginPending.current) {
        currentPageLoginPending.current = false;
        callLoginCallback.splice(0);
      }
    }

    window.addEventListener("pageshow", resetLoginNavigation);
    return () => {
      window.removeEventListener("pageshow", resetLoginNavigation);
      loginWindow.dispose();
    };
  }, [loginWindow]);
  /** 与 microApp 下发 authProcessorShow 是否展示授权 UI 一致，仅 true 时 popstate 再同步为 false，避免重复 setData */
  const authProcessorShowByMainRef = useRef(false);

  function loadingClose() {
    setTimeout(() => {
      const loadingContainer = document.getElementById("runtime-loading");
      loadingContainer ? (loadingContainer.style.display = "none") : "";
    }, 0);
  }

  // 浏览器前进/后退时同步子应用「授权处理」为隐藏态（仅当前序已 setData 为 true 时执行，避免无展示仍反复 setData）
  // useEffect(() => {
  //   const onPopState = () => {
  //     if (!authProcessorShowByMainRef.current) return;
  //     authProcessorShowByMainRef.current = false;
  //     microApp.setData("freelog-pc-common-auth", {
  //       authProcessorShow: false,
  //       mainAppType: "exhibitInRuntime", // exhibitInRuntime, 表示"授权处理在运行时"的场景
  //     });
  //   };
  //   window.addEventListener("popstate", onPopState);
  //   return () => {
  //     window.removeEventListener("popstate", onPopState);
  //   };
  // }, []);

  useEffect(() => {
    document.title = FI18n.i18nNext.t("noderuntime_nodeloading_tabtitle");
    const nodeDomain = getNodeName();
    Promise.all([requestNodeInfo(nodeDomain), freelogAuth.getUserInfo()]).then(
      async (values: any) => {
        const nodeData = values[0];
        if (!nodeData.data) {
          UI(NODE_NONE, null);
          return;
        }
        const userInfo = values[1];
        const nodeInfo = nodeData.data;
        const {
          // nodeName,
          // tags,
          // nodeLogo,
          // nodeTitle,
          // nodeShortDescription,
          // ownerUserName,
          ownerUserId,
          // nodeSuspendInfo,
        } = nodeInfo;

        freelogApp.nodeInfo = nodeInfo;
        // {
        //   nodeName,
        //   tags,
        //   nodeLogo,
        //   nodeTitle,
        //   nodeShortDescription,
        //   ownerUserName,
        //   ownerUserId,
        //   // nodeSuspendInfo,
        // };
        freelogAuth.nodeInfo = nodeData.data;
        const isOwner = ownerUserId === userInfo?.userId;
        setUserInfo(userInfo, isOwner);
        document.title = nodeInfo.nodeTitle
          ? nodeInfo.nodeTitle
          : nodeInfo.nodeName;

        init(nodeInfo.nodeId);
        const entry =
          freelogAuth.devData.type == 3
            ? freelogAuth.devData.params["auth"]
            : "";
        await microApp.renderApp({
          "router-mode": "pure",
          name: "freelog-pc-common-auth",
          data: { freelogApp: bindName("freelog-pc-common-auth") },
          url: entry || urls.authProcessor,
          container: document.getElementById(
            "freelog-pc-common-auth",
          ) as HTMLElement,
        });
        // window.vconsole = new VConsole()
        // if (devData.type !== DEV_FALSE && devData.config.vconsole) {
        //   window.vconsole = new VConsole();
        // }
        // if (devData.type !== DEV_FALSE) {
        //   const script = document.createElement("script");
        //   script.src = "/vconsole.min.js";
        //   document.head.appendChild(script);
        //   script.onload = () => {
        //     // @ts-ignore
        //     window.vconsole = new window.VConsole();
        //   };
        // }
        Object.freeze(freelogApp.nodeInfo);
        // eslint-disable-next-line @typescript-eslint/ban-ts-comment
        // @ts-ignore
        freelogApp.status.authUIMounted = true;
        setOutData(nodeInfo);
        // 1:公开 2:私密 4:冻结 8:暂停 -1:删除
        // 节点删除
        if (nodeInfo.status == -1) {
          UI(NODE_DELETED, nodeInfo);
          return;
        }
        // 节点冻结
        if (nodeInfo.status == 4) {
          UI(NODE_FREEZED, nodeInfo);
          return;
        }
        // 节点暂停
        if (nodeInfo.status == 8) {
          UI(NODE_OFFLINE, nodeInfo);
          return;
        }
        // 私密节点
        if (nodeInfo.status == 2 && nodeInfo.ownerUserId !== userInfo?.userId) {
          UI(NODE_PRIVATE, nodeInfo);
          return;
        }
        // 用户冻结
        if (userInfo && userInfo.status == 1) {
          UI(USER_FREEZED, userInfo);
          return;
        }
        // 没有主题
        if (!nodeInfo.nodeThemeId) {
          UI(THEME_NONE, nodeInfo);
          return;
        }
        nodeInfo.themeAuthInfo.isAvailable = !(
          (nodeInfo.themeAuthInfo.defaulterIdentityType & 1) == 1 ||
          (nodeInfo.themeAuthInfo.defaulterIdentityType & 2) == 2
        );
        setNodeInfo(nodeInfo);
        if (freelogApp.isWeChatOrQQ()) {
          freelogApp.updateWechatShare(
            null,
            {
              title: nodeInfo.nodeTitle, // 分享标题
              desc: nodeInfo.nodeShortDescription, // 分享描述
              imgUrl:
                nodeInfo.nodeLogo ||
                nodeInfo.themeInfo.versionInfo.exhibitProperty
                  .options_logoImage, // 分享图标
            },
            {
              title: nodeInfo.nodeTitle, // 分享标题
              imgUrl:
                nodeInfo.nodeLogo ||
                nodeInfo.themeInfo.versionInfo.exhibitProperty
                  .options_logoImage, // 分享图标
            },
          );
        }
        if (!nodeInfo.themeAuthInfo.isAuth) {
          if (!nodeInfo.themeAuthInfo.isAvailable) {
            // 主题异常
            UI(THEME_ERROR, nodeInfo);
            return;
          } else {
            freelogApp
              .addAuth(null, nodeInfo.themeInfo.exhibitId, {
                immediate: true,
              })
              .then((res: any) => {
                if (res.status != SUCCESS) {
                  upperUI();
                } else {
                  window.location.reload();
                }
              });
          }
        } else {
          // 初始化软件库实例
          const instance = new FreelogLibrary();

          (window as any).FreelogLibrary = instance;

          const container = document.getElementById("freelog-plugin-container");
          await freelogApp.mountExhibitWidget(null, {
            widget: nodeInfo.themeInfo,
            container,
            property: nodeInfo.themeInfo.versionInfo.exhibitProperty,
            dependencyTree: nodeInfo.themeInfo.versionInfo.dependencyTree,
            exhibitId: nodeInfo.themeInfo.exhibitId,
            renderWidgetOptions: {
              lifeCycles: {
                beforemount: () => {
                  loadingClose();
                },
                mounted: () => {
                  freelogApp.status.themeMounted = true;
                },
              },
              data: { themeInfo: nodeInfo.themeInfo },
              iframe:
                nodeInfo.themeInfo.versionInfo.exhibitProperty.bundleTool ===
                "vite"
                  ? true
                  : false,
            },
          });
        }
      },
    );
  }, []);
  const openAuthForTheme = () => {
    freelogApp
      .addAuth(null, nodeInfoData.themeInfo.exhibitId, {
        immediate: true,
      })
      .then((res: any) => {
        if (res.status != SUCCESS) {
          upperUI();
        } else {
          window.location.reload();
        }
      });
  };
  useEffect(() => {
    updateLock(false);
  }, [events]);
  function loginFinished(type: number, data?: { userId: number }) {
    const fromAuth = loginFromAuth.current;
    loginFromAuth.current = false;
    const authorizationCallbacks = authLoginCallbacks.current.splice(0);
    const pendingCalls = callLoginCallback.splice(0);
    if (type === SUCCESS) {
      const isOwner = freelogAuth.nodeInfo?.ownerUserId === data?.userId;
      setUserInfo(data, isOwner);
      if (loginCallback.length === 0 && pendingCalls.length === 0) {
        reload();
      }
      loginCallback.forEach((func: any) => {
        func && func();
      });
      clearEvent();
    } else if (type === USER_CANCEL) {
      authorizationCallbacks.forEach((callback) => callback(USER_CANCEL));
      loginErrorCallback.forEach((func: any) => {
        func && func();
      });

      if (fromAuth) {
        lowerUI(true);
      }
    }
    pendingCalls.forEach((callback: (result: number) => void) => callback(type));
  }

  // 遍历顺序是否永远一致
  function updateEvents(event?: any) {
    const eventMap = updateEvent(event);
    updateLock(true);
    const arr: any = [];
    eventMap.forEach((val: any) => {
      arr.push(val);
    });
    setEvents(arr);
    if (!arr.length) {
      authProcessorShowByMainRef.current = false;
      microApp.setData("freelog-pc-common-auth", {
        authProcessorShow: false,
        mainAppType: "exhibitInRuntime", // exhibitInRuntime, 表示"授权处理在运行时"的场景
      });
      lowerUI();
    } else {
      arr.forEach(async (item: any) => {
        if (item.isTheme) {
          setThemeAuthInfo(item);
        }
        const waiting = () => {
          return new Promise((resolve) => {
            upperUI(true);
            authProcessorShowByMainRef.current = true;
            microApp.setData("freelog-pc-common-auth", {
              authProcessorShow: true,
              mainAppType: "exhibitInRuntime", // exhibitInRuntime, 表示"授权处理在运行时"的场景
              mainAppFuncs: {
                contracted: (eventId: string, type: number, data: any) => {
                  endEvent(eventId, type, data);
                  resolve && resolve(null);
                },
                login: (callback?: (result: number) => void) => {
                  if (currentPageLoginPending.current) return;
                  if (typeof callback === "function") authLoginCallbacks.current.push(callback);
                  setEventType(LOGIN);
                  loginFromAuth.current = true;
                  login();
                },
              },
              nodeId: freelogAuth.nodeInfo.nodeId,
              licensorId: item.eventId,
            });
          });
        };
        await waiting();
      });
    }
  }
  function UI(type: any, data: any) {
    loadingClose();
    setIsOut(false);
    setEventType(type);
    switch (type) {
      case NODE_DELETED:
        outOfContent(data);
        break;
      case NODE_FREEZED:
        outOfContent(data);
        break;
      case THEME_NONE:
        outOfContent(data);
        break;
      case USER_FREEZED:
        outOfContent(data);
        break;
      case THEME_ERROR:
        outOfContent(data);
        break;
      case NODE_OFFLINE:
        outOfContent(data);
        break;
      case NODE_PRIVATE:
        outOfContent(data);
        break;
      case NODE_NONE:
        outOfContent(data);
        break;
      case LOGIN:
        login(data === "register" ? "register" : "login");
        break;
      case CONTRACT:
        updateEvents();
        break;
      case LOGIN_OUT:
        longinOut();
        break;
      default:
        updateEvents();
    }
  }
  function outOfContent(data: any) {
    setOutData(data);
    setIsOut(true);
    upperUI();
  }
  function updateUI() {
    updateEvents();
  }
  function login(entry: AuthEntry = "login") {
    if (currentPageLoginPending.current) return;
    if (/MicroMessenger/i.test(navigator.userAgent)) {
      loginInCurrentPage(entry);
      return;
    }
    if (loginStatus.current === "error") void loginWindow.check();
    loginWindow.start(freelogAuth.nodeInfo, loginFinished, entry);
  }

  function loginInCurrentPage(entry: AuthEntry) {
    if (currentPageLoginPending.current) return;
    const url = buildAuthUrl(entry, freelogAuth.nodeInfo, window.location.href);
    currentPageLoginPending.current = true;
    loginWindow.dispose();
    loginStatus.current = null;
    loginFromAuth.current = false;
    authLoginCallbacks.current.length = 0;
    // A return navigation initializes a new page instead of completing this SDK call.
    callLoginCallback.splice(0);
    window.location.assign(url);
  }

  async function longinOut() {
    upperUI();
    await freelogAuth.loginOut().then((res: any) => {
      if (res.data.errCode === 0) {
        reload();
      }
    });
    lowerUI();
  }
  registerUI(UI, updateUI);

  return (
    <div id="freelog-mobile-auth" className="w-100x h-100x over-h">
      {isOut ? (
        <OutOf eventType={eventType} outData={outData} onPrivateLogin={() => loginInCurrentPage("login")} />
      ) : nodeInfoData &&
        themeAuthInfo &&
        !nodeInfoData.themeAuthInfo.isAuth ? (
        !nodeInfoData.themeAuthInfo.isAvailable ? (
          <NodeError
          // currentExhibit={themeAuthInfo}
          // setThemeCancel={openAuthForTheme}
          />
        ) : (
          <ThemeCancel
            currentExhibit={themeAuthInfo}
            setThemeCancel={openAuthForTheme}
          />
        )
      ) : null}
    </div>
  );
}

export default App;

async function requestNodeInfo(nodeDomain: string) {
  const info = await getInfoByNameOrDomain.bind({ name: "node" })({
    nodeDomain,
    isLoadOwnerUserInfo: 1,
    isLoadThemeAuthAndDependency: 1,
  });
  return info.data;
}

// function getDomain(url: string) {
//   if (url.split(".")[0] === "t") {
//     return url.split(".")[1];
//   }
//   return url.split(".")[0];
// }

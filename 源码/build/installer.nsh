; Flipside · NSIS 自定义脚本
;
; 目的：
; 1) 修复旧版安装残留的桌面快捷方式。旧快捷方式的 IconLocation 指向
;    %LOCALAPPDATA%\Programs\flipside\app.ico，但新版安装包已不再写入该文件，
;    结果是桌面图标变成白方块。这里在安装结束时用 exe 自带图标重建快捷方式。
; 2) 让安装进度只有一个解压阶段（配合 package.json 的 useZip + differentialPackage:false），
;    避免“先解 7z 到临时目录、再复制到安装目录”导致进度条回退。

!macro customInstall
  SetShellVarContext current

  ; 桌面快捷方式：始终重建，图标直接取 $INSTDIR\Flipside.exe
  CreateShortCut "$DESKTOP\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 "" "" "${APP_DESCRIPTION}"
  WinShell::SetLnkAUMI "$DESKTOP\${SHORTCUT_NAME}.lnk" "${APP_ID}"

  ; 开始菜单快捷方式：同样指向 exe，避免旧 app.ico 引用
  CreateShortCut "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0 "" "" "${APP_DESCRIPTION}"
  WinShell::SetLnkAUMI "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "${APP_ID}"

  ; 通知资源管理器刷新图标缓存
  System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
!macroend

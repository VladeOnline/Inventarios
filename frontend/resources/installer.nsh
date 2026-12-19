!include "nsDialogs.nsh"
!include "WinMessages.nsh"

!macro customWelcomePage
  Page custom RanchoWelcomeCreate

  Function RanchoWelcomeCreate
    ${If} ${isUpdated}
      Abort
    ${EndIf}

    !insertmacro MUI_HEADER_TEXT "Bienvenido a Rancho Grande" "Instalación para Windows"
    nsDialogs::Create 1018
    Pop $0
    ${If} $0 == error
      Abort
    ${EndIf}

    CreateFont $1 "Segoe UI" 9 700
    CreateFont $2 "Segoe UI" 19 700
    CreateFont $3 "Segoe UI" 10 700
    CreateFont $4 "Segoe UI" 9 400

    ${NSD_CreateLabel} 0u 0u 100% 58u ""
    Pop $0
    SetCtlColors $0 FFFFFF 176044

    ${NSD_CreateLabel} 12u 8u 270u 12u "AGRÍCOLA RANCHO GRANDE"
    Pop $0
    SetCtlColors $0 CDE9D3 176044
    SendMessage $0 ${WM_SETFONT} $1 1

    ${NSD_CreateLabel} 12u 24u 270u 26u "Bienvenido"
    Pop $0
    SetCtlColors $0 FFFFFF 176044
    SendMessage $0 ${WM_SETFONT} $2 1

    ${NSD_CreateLabel} 12u 66u 270u 16u "Tu inventario, más cerca de ti."
    Pop $0
    SetCtlColors $0 173D2C FFFFFF
    SendMessage $0 ${WM_SETFONT} $3 1

    ${NSD_CreateLabel} 12u 85u 270u 29u "Consulta productos, registra movimientos y revisa tus existencias desde esta computadora, incluso sin Internet."
    Pop $0
    SetCtlColors $0 344E40 FFFFFF
    SendMessage $0 ${WM_SETFONT} $4 1

    ${NSD_CreateLabel} 12u 118u 270u 22u "Para continuar, haz clic en Siguiente. El asistente Gemini requiere conexión a Internet."
    Pop $0
    SetCtlColors $0 52685B FFFFFF
    SendMessage $0 ${WM_SETFONT} $4 1

    nsDialogs::Show
  FunctionEnd
!macroend

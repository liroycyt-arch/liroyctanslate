; LC Translate+ installer (Inno Setup 6) - Liroy C
; Installs per-user (no admin needed) into the CEP extensions folder, enables unsigned CEP panels, supports clean uninstall.
[Setup]
AppId={{8F2C1D5E-4B7A-4C9E-A3D1-5E6F7A8B9C0D}
AppName=LC Translate+
AppVersion=1.0.0
AppPublisher=Liroy C
DefaultDirName={userappdata}\Adobe\CEP\extensions\com.liroyc.lctranslate
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=no
PrivilegesRequired=lowest
OutputDir=..\dist
OutputBaseFilename=LC-Translate-Plus-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayName=LC Translate+
CloseApplications=no

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"

[Messages]
SetupAppTitle=התקנת LC Translate+
SetupWindowTitle=התקנת LC Translate+
WelcomeLabel1=ברוכים הבאים ל-LC Translate+
WelcomeLabel2=אשף זה יתקין את התוסף LC Translate+ של Liroy C עבור Adobe After Effects.%n%nסגור את After Effects לפני ההמשך.
FinishedHeadingLabel=ההתקנה הושלמה
FinishedLabelNoIcons=הפעל מחדש את After Effects ופתח את התוסף דרך Window ← Extensions ← LC Translate+.
ButtonInstall=התקן
ButtonNext=הבא
ButtonFinish=סיום
ButtonCancel=ביטול
ConfirmUninstall=להסיר את LC Translate+ ואת ההגדרות השמורות שלו מהמחשב?
UninstalledAll=LC Translate+ הוסר בהצלחה.

[Files]
Source: "..\stage\ext\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Registry]
Root: HKCU; Subkey: "Software\Adobe\CSXS.9";  ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.10"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.11"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue
Root: HKCU; Subkey: "Software\Adobe\CSXS.12"; ValueType: string; ValueName: "PlayerDebugMode"; ValueData: "1"; Flags: uninsdeletevalue

[UninstallDelete]
Type: filesandordirs; Name: "{userappdata}\LC Translate+"
Type: filesandordirs; Name: "{tmp}\lc-translate"

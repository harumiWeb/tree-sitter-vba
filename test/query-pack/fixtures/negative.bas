VERSION 5.00
Object = "{12345678-1234-1234-1234-1234567890AB}#1.0#0"; "Widget.ocx"
Begin VB.Form Form1
    Picture = "Form1.frx":00AF
End
Attribute VB_Name = "NotACall"
Sub Probe()
    x = &HFF
    s = "Fake(1)"
    ' Ghost(2)
    Call RealTarget(3)
End Sub

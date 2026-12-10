#If Flag Then
Sub Same()
Attribute Same.VB_Description = "first"
    Call Hit(1)
#Else
Sub Same()
Attribute Same.VB_Description = "second"
    Call Hit(2)
#End If
    Call SharedTarget(3)
End Sub
Public Event Changed()
Attribute Changed.VB_Description = "event"

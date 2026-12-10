#If A Then
Public Sub Same()
    Call Hit(1)
#ElseIf B Then
Private Sub Same()
    Call Hit(2)
#Else
Sub Same()
    Call Hit(3)
#End If
    Call SharedTarget(4)
End Sub
#If A Then
Property Get Choice() As Long
#ElseIf B Then
Property Let Choice(ByVal incoming As Long)
#Else
Property Set Choice(ByVal incoming As Object)
#End If
    Call Store(1)
End Property

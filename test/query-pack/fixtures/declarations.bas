Option Explicit
Private Declare Sub NativeSub Lib "demo" (ByVal arg As Long)
Public Declare Function NativeFunc Lib "demo" () As Long
Public Event Changed(ByVal eventArg As Long)
Public Type Record
    Item As Long
End Type
Public Enum Mode
    First = 1
End Enum
Private cache As Long, count As Long
Private Const Limit As Long = 2
Public Sub Start(ByVal input As Long)
    Dim local As Long
End Sub
Private Function Calc(Optional ByVal value As Long = 1) As Long
    Calc = value
End Function
Public Property Get Value() As Long
    Value = cache
End Property
Public Property Let Value(ByVal incoming As Long)
    cache = incoming
End Property
Public Property Set ObjectValue(ByVal incoming As Object)
    Set holder = incoming
End Property

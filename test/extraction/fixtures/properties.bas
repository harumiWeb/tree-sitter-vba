Property Get Value() As Long
    Value = 1
End Property
Property Let Value(ByVal incoming As Long)
    Call Store(incoming)
End Property

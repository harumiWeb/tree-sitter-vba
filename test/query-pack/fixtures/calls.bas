Sub Probe()
    Call Target(Inner(1))
    Foo 1
    obj.Run 2
    With obj
        .DoWork 3
    End With
    x = obj.Fetch(4)
    x = arr(0)
    Bare
End Sub

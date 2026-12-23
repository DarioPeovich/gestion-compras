PROCEDURE TRG_IDExternalHeredado()
sFile		is string	= H.FileName
nUserID		is int		= {sFile + ".UserID", indItem}
sID			is string	= {sFile + ".IDExternal", indItem}
bRepeated	is boolean	= False

IF NoSpace(sID) = "" THEN RETURN

HReadFirst(sFile, "UserID")
WHILE NOT HOut(sFile)
	IF {sFile + ".UserID", indItem} <> nUserID AND {sFile + ".IDExternal", indItem} = sID THEN
		bRepeated = True
		BREAK
	END
	HReadNext(sFile, "UserID")
END

HReadSeekFirst(sFile, "UserID", nUserID)
IF bRepeated AND HFound(sFile) THEN
	{sFile + ".IDExternal", indItem} = ""
	HModify(sFile)
END

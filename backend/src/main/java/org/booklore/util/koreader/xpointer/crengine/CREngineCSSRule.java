package org.booklore.util.koreader.xpointer.crengine;

import java.util.List;

public record CREngineCSSRule (
        List<String> selectors,
        CREngineCSSCondition condition,
        List<CREngineCSSDeclaration> declarations
) { }

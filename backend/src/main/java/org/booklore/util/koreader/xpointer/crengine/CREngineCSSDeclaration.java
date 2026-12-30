package org.booklore.util.koreader.xpointer.crengine;

public record CREngineCSSDeclaration (
        String property,
        String value,
        boolean isImportant
) {}
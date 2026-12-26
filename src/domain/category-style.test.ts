import { categoryStyle, defaultCategoryStyle, parseCategoryStyles } from "./category-style"

describe("category styles", () => {
  it("has a distinct default for the refined categories", () => {
    expect(defaultCategoryStyle("P2P payments").icon).toBe("users")
    expect(defaultCategoryStyle("Auto").icon).toBe("car")
    expect(defaultCategoryStyle("Transit & rideshare").icon).toBe("bus")
    expect(defaultCategoryStyle(null).icon).toBe("tag")
    expect(defaultCategoryStyle("Something new")).toEqual(defaultCategoryStyle("Something new"))
  })

  it("keeps valid choices and falls back for invalid ones", () => {
    const styles = parseCategoryStyles({
      Auto: { color: "#112233", icon: "bus" },
      Pets: { color: "url(x)", icon: "nope" },
      "": { color: "sky", icon: "bus" },
      Bad: 3,
    })
    expect(styles).toEqual({
      Auto: { color: "#112233", icon: "bus" },
      Pets: defaultCategoryStyle("Pets"),
    })
    expect(categoryStyle("constructor", styles).icon).toBe("tag")
  })
})

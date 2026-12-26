using System.IO.Compression;
using System.Xml.Linq;
using ClosedXML.Excel;
using Microsoft.AspNetCore.Mvc;
using Moq;
using OneSGetDatabases.Core.Interfaces;
using OneSGetDatabases.Core.Models;
using OneSGetDatabases.Web.Controllers;
using Xunit;

namespace OneSGetDatabases.Tests;

public class DatabaseExcelExportTests
{
    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    public void Export_CreatesFilterableExcelTable(bool selected, bool empty)
    {
        var database = new InfoBaseItem { Name = "=1+1", Description = "'База & описание" };
        var cache = new Mock<IDatabaseCacheService>();
        cache.Setup(service => service.GetAll()).Returns([database, new InfoBaseItem { Name = "Другая" }]);
        var controller = new ExportController(cache.Object, Mock.Of<IDbmsInspectorService>());

        var result = Assert.IsType<FileContentResult>(selected
            ? controller.ExportSelectedExcel([database])
            : controller.ExportExcel(search: empty ? "бижутерия" : database.Description));

        Assert.EndsWith(".xlsx", result.FileDownloadName);
        Assert.Equal("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", result.ContentType);
        using var archive = new ZipArchive(new MemoryStream(result.FileContents));
        XNamespace spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        using var tableStream = Assert.Single(archive.Entries, entry => entry.FullName.StartsWith("xl/tables/", StringComparison.Ordinal)).Open();
        var table = XDocument.Load(tableStream).Root!;
        Assert.Equal("Databases", (string?)table.Attribute("name"));
        Assert.Equal("A1:N2", (string?)table.Attribute("ref"));
        Assert.Equal("A1:N2", (string?)table.Element(spreadsheet + "autoFilter")?.Attribute("ref"));
        Assert.Equal(14, table.Element(spreadsheet + "tableColumns")!.Elements().Count());

        using var workbook = new XLWorkbook(new MemoryStream(result.FileContents));
        var sheet = workbook.Worksheet("Базы 1С");
        Assert.Equal("База 1С", sheet.Cell("C1").GetText());
        if (empty)
        {
            Assert.True(sheet.Range("A2:N2").IsEmpty());
            return;
        }

        Assert.Equal(1d, sheet.Cell("A2").GetDouble());
        Assert.False(sheet.Cell("C2").HasFormula);
        Assert.Equal(database.Name, sheet.Cell("C2").GetText());
        Assert.Equal(database.Description, sheet.Cell("D2").GetText());
    }

    [Fact]
    public void FilteredExport_SearchesByConnectionPath()
    {
        var cache = new Mock<IDatabaseCacheService>();
        cache.Setup(service => service.GetAll()).Returns([
            new InfoBaseItem { Name = "Нужная база", ConnectionPath = "server-sandbox/catalog" },
            new InfoBaseItem { Name = "Другая база" }
        ]);
        var controller = new ExportController(cache.Object, Mock.Of<IDbmsInspectorService>());

        var result = Assert.IsType<FileContentResult>(controller.ExportExcel(search: "server-sandbox"));

        using var workbook = new XLWorkbook(new MemoryStream(result.FileContents));
        Assert.Equal("Нужная база", workbook.Worksheet("Базы 1С").Cell("C2").GetText());
    }
}

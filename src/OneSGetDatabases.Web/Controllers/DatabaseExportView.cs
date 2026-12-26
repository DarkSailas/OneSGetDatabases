using OneSGetDatabases.Core.Models;

namespace OneSGetDatabases.Web.Controllers;

public sealed record DatabaseExportView(
    string? Environment = null,
    string? Search = null,
    string? SqlServer = null,
    string? Platform = null,
    string? Cluster = null,
    string? SortBy = "cluster",
    string? SortDir = "asc")
{
    internal IEnumerable<InfoBaseItem> Select(
        IEnumerable<InfoBaseItem> catalog, ConnectionPathIndex.Snapshot? paths, string[]? keys)
    {
        var items = DatabasesController.QueryCatalog(
            catalog, paths, Environment, Search, SqlServer, Platform, Cluster, SortBy, SortDir);

        if (keys is null)
            return items;

        var selected = keys.ToHashSet(StringComparer.Ordinal);
        return items.Where(item => selected.Contains(item.UniqueKey));
    }
}

public sealed record SelectedCatalogExport(string[] Keys, DatabaseExportView View);
